//! Confianza por repositorio (auditoría H-01).
//!
//! Git ejecuta programas definidos en la configuración local del repo (`.git/config`) y en `.git/hooks`.
//! Una carpeta ajena (zip, USB, carpeta compartida) puede traerlos ya puestos: `core.sshCommand`, filtros
//! `clean/smudge`, credential helpers, hooks de commit/checkout... Antes de lanzar CUALQUIER comando git en un
//! repo se calcula la lista de esas «cosas que git ejecutaría». Al abrir un repo SE PREGUNTA SIEMPRE si el usuario
//! no lo ha aceptado antes (con o sin comandos propios): el error `untrusted_repo` impide ejecutar nada más en él.
//!
//! El usuario elige entre tres respuestas: **Sí, no volver a preguntar** (se guarda en disco, `trusted-repos.json`, en
//! la carpeta de configuración del usuario), **Sí, solo esta vez** (solo en memoria: se olvida al cerrar CaesarGit) y
//! **No** (no se abre). Lo aceptado va ligado a una huella de la lista de comandos del repo: si la lista cambia (otra
//! clave peligrosa, otro hook), se vuelve a preguntar.
//!
//! Leer la config con `git config --list` no ejecuta nada, y `rev-parse` tampoco: es seguro hacerlo antes de confiar.
use crate::error::{AppError, Result};
use crate::git::executor;
use crate::security::path_guard;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Cada cuánto se vuelve a calcular la lista (los comandos se encadenan: no se recalcula en cada uno).
const RECHECK: Duration = Duration::from_secs(30);

#[derive(Default)]
struct State {
    loaded: bool,
    /// ruta canónica del repo -> huella aceptada PARA SIEMPRE (guardada en disco)
    trusted: HashMap<String, String>,
    /// ruta canónica -> huella aceptada solo en esta sesión (en memoria)
    session: HashMap<String, String>,
    /// ruta canónica -> (huella comprobada, cuándo)
    verified: HashMap<PathBuf, (String, Instant)>,
}

static STATE: Lazy<Mutex<State>> = Lazy::new(|| Mutex::new(State::default()));

#[cfg(test)]
static TEST_TRUSTED: Lazy<Mutex<Vec<PathBuf>>> = Lazy::new(|| Mutex::new(Vec::new()));

#[cfg(test)]
static TEST_STRICT: Lazy<Mutex<Vec<PathBuf>>> = Lazy::new(|| Mutex::new(Vec::new()));

/// Solo para tests: este repo pregunta SIEMPRE, aunque no defina comandos (como en producción). Los demás repos temporales
/// de los tests solo preguntan si traen comandos propios, para que cada test no tenga que aceptar su repo.
#[cfg(test)]
pub fn test_strict(path: &Path) {
    let p = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    TEST_STRICT.lock().unwrap_or_else(|e| e.into_inner()).push(p);
}

fn ask_always(_root: &Path) -> bool {
    #[cfg(test)]
    return TEST_STRICT.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|p| p == _root);
    #[cfg(not(test))]
    true
}

/// Solo para tests de otros módulos: marca un repo como de confianza sin pasar por la lista.
#[cfg(test)]
pub fn test_trust(path: &Path) {
    let p = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    TEST_TRUSTED.lock().unwrap_or_else(|e| e.into_inner()).push(p);
}

#[derive(Serialize, Deserialize, Default)]
struct StoreFile {
    trusted: Vec<StoreEntry>,
}
#[derive(Serialize, Deserialize)]
struct StoreEntry {
    path: String,
    fp: String,
}

#[cfg(not(test))]
fn store_path() -> Option<PathBuf> {
    let base = if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library").join("Application Support"))
    } else {
        std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
    };
    base.map(|b| b.join("CaesarGit").join("trusted-repos.json"))
}

/// En los tests no se toca el disco del usuario.
#[cfg(test)]
fn store_path() -> Option<PathBuf> {
    None
}

fn lock() -> std::sync::MutexGuard<'static, State> {
    let mut g = STATE.lock().unwrap_or_else(|e| e.into_inner());
    if !g.loaded {
        g.loaded = true;
        if let Some(text) = store_path().and_then(|p| std::fs::read_to_string(p).ok()) {
            if let Ok(f) = serde_json::from_str::<StoreFile>(&text) {
                g.trusted = f.trusted.into_iter().map(|e| (e.path, e.fp)).collect();
            }
        }
        g.session = take_handoff();
    }
    g
}

/// Aceptaciones «solo esta vez» que se entregan al nuevo proceso tras reiniciar por una actualización.
#[derive(Serialize, Deserialize)]
struct Handoff {
    /// Segundos desde la época: pasado `HANDOFF_TTL` el archivo se ignora.
    at: u64,
    trusted: Vec<StoreEntry>,
}

/// Validez del traspaso: se guarda antes de descargar, así que cubre descarga + instalación + reinicio.
const HANDOFF_TTL: u64 = 30 * 60;

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn handoff_path() -> Option<PathBuf> {
    store_path().map(|p| p.with_file_name("session-trust.json"))
}

/// Antes de reiniciar para actualizar: guarda las aceptaciones de esta sesión (repos abiertos que el usuario aceptó «solo esta
/// vez») para que la app nueva reabra las pestañas sin preguntar otra vez. Solo vale 30 minutos y se borra al leerlo.
/// Seguridad: se guarda la huella (hooks/filtros/config peligrosa) con que se aceptó; si el repo cambió entre tanto, la huella
/// ya no coincide y se vuelve a preguntar como siempre.
pub fn save_session_handoff() {
    let Some(p) = handoff_path() else { return };
    let entries: Vec<StoreEntry> = lock().session.iter().map(|(path, fp)| StoreEntry { path: path.clone(), fp: fp.clone() }).collect();
    if entries.is_empty() {
        let _ = std::fs::remove_file(p);
        return;
    }
    if let Ok(text) = serde_json::to_string(&Handoff { at: now_secs(), trusted: entries }) {
        let _ = std::fs::write(p, text);
    }
}

/// Lee (y borra) el traspaso del reinicio anterior. Vacío si no existe, está caducado o es ilegible.
fn take_handoff() -> HashMap<String, String> {
    let Some(p) = handoff_path() else { return HashMap::new() };
    let text = std::fs::read_to_string(&p);
    let _ = std::fs::remove_file(&p);
    let Ok(h) = text.map_err(|_| ()).and_then(|t| serde_json::from_str::<Handoff>(&t).map_err(|_| ())) else { return HashMap::new() };
    if now_secs().saturating_sub(h.at) > HANDOFF_TTL {
        return HashMap::new();
    }
    h.trusted.into_iter().map(|e| (e.path, e.fp)).collect()
}

fn persist(trusted: &HashMap<String, String>) {
    let Some(p) = store_path() else { return };
    let mut entries: Vec<StoreEntry> = trusted.iter().map(|(path, fp)| StoreEntry { path: path.clone(), fp: fp.clone() }).collect();
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    if let Some(dir) = p.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(text) = serde_json::to_string_pretty(&StoreFile { trusted: entries }) {
        let _ = std::fs::write(p, text);
    }
}

fn key_of(root: &Path) -> String {
    root.to_string_lossy().into_owned()
}

/// FNV-1a de 64 bits (no es criptográfica: solo detecta cambios en la lista).
fn fingerprint(risks: &[String]) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in risks.join("\n").as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

// ───────────────────────── qué se considera peligroso ─────────────────────────

/// ¿Esta clave de config (con ese valor) hace que git ejecute un programa o amplíe lo que puede ejecutar?
fn is_dangerous(key: &str, val: &str) -> bool {
    let k = key.to_ascii_lowercase();
    let Some((section, _)) = k.split_once('.') else { return false };
    let name = k.rsplit('.').next().unwrap_or("");
    // Subsección: lo que queda entre la sección y el nombre (`url.<base>.insteadOf`, `filter.<x>.clean`...).
    let sub = if k.matches('.').count() >= 2 { &k[section.len() + 1..k.len() - name.len() - 1] } else { "" };
    if val.trim().is_empty() {
        return false;
    }
    match section {
        "core" => matches!(name, "sshcommand" | "gitproxy" | "pager" | "editor" | "askpass" | "hookspath" | "alternaterefscommand"),
        "sequence" => name == "editor",
        "credential" => name == "helper",
        "gpg" => name == "program",
        "diff" => matches!(name, "external" | "textconv" | "command"),
        "merge" => name == "driver",
        "filter" => matches!(name, "clean" | "smudge" | "process"),
        "remote" => matches!(name, "uploadpack" | "receivepack" | "vcs"),
        "pager" => true,
        "include" | "includeif" => name == "path",
        "trailer" => matches!(name, "cmd" | "command"),
        "interactive" => name == "difffilter",
        "lfs" => name == "path",
        "protocol" => name == "allow" && val.trim().eq_ignore_ascii_case("always"),
        "submodule" => name == "update" && val.trim_start().starts_with('!'),
        "url" => matches!(name, "insteadof" | "pushinsteadof") && sub.contains("::"),
        _ => false,
    }
}

fn short(s: &str) -> String {
    let clean: String = s.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    if clean.chars().count() > 100 {
        clean.chars().take(100).collect::<String>() + "…"
    } else {
        clean
    }
}

/// Salida de `git config --list --show-scope -z`: pares `ámbito\0clave\nvalor\0`. Solo cuentan los ámbitos
/// del propio repo (`local`, `worktree`); el global y el del sistema son del usuario.
fn risky_config(out: &str) -> Vec<String> {
    let toks: Vec<&str> = out.split('\0').collect();
    let mut risks = Vec::new();
    for pair in toks.chunks(2) {
        let [scope, kv] = pair else { continue };
        if *scope != "local" && *scope != "worktree" {
            continue;
        }
        let (key, val) = kv.split_once('\n').unwrap_or((kv, ""));
        if is_dangerous(key, val) {
            risks.push(format!("{key} = {}", short(val)));
        }
    }
    risks
}

#[cfg(unix)]
fn is_exec(p: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(p).map(|m| m.permissions().mode() & 0o111 != 0).unwrap_or(false)
}
#[cfg(not(unix))]
fn is_exec(_p: &Path) -> bool {
    true
}

/// Hooks reales (no `.sample`, no `.disabled`) que git ejecutaría.
async fn risky_hooks(root: &Path) -> Vec<String> {
    let Ok(out) = executor::read(root, &["rev-parse", "--git-path", "hooks"]).await else { return Vec::new() };
    let dir = PathBuf::from(out.trim_end_matches(['\n', '\r']));
    let dir = if dir.is_absolute() { dir } else { root.join(dir) };
    let Ok(rd) = std::fs::read_dir(&dir) else { return Vec::new() };
    let mut names: Vec<String> = Vec::new();
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.ends_with(".sample") || name.ends_with(".disabled") {
            continue;
        }
        let p = e.path();
        if p.is_file() && is_exec(&p) {
            // Los hooks que genera Git LFS (texto exacto de git-lfs) no cuentan: los escribe él solo al usar el repo y
            // si contaran, un repo con LFS pediría confianza otra vez a mitad de sesión.
            if std::fs::read_to_string(&p).is_ok_and(|t| is_lfs_hook(&name, &t)) {
                continue;
            }
            names.push(format!("hook: {}", short(&name)));
        }
    }
    names
}

/// Texto EXACTO que git-lfs 3.x escribe como hook (`post-checkout`, `post-commit`, `post-merge`, `pre-push`).
/// Se compara completo (no por prefijo): un hook con una sola línea más, o distinta, ya no coincide.
pub fn lfs_hook_text(name: &str) -> Option<String> {
    if !matches!(name, "post-checkout" | "post-commit" | "post-merge" | "pre-push") {
        return None;
    }
    Some(format!(
        "#!/bin/sh\ncommand -v git-lfs >/dev/null 2>&1 || {{ echo >&2 \"\\nThis repository is configured for Git LFS but 'git-lfs' was not found on your path. If you no longer wish to use Git LFS, remove this hook by deleting the '{name}' file in the hooks directory (set by 'core.hookspath'; usually '.git/hooks').\\n\"; exit 2; }}\ngit lfs {name} \"$@\"\n"
    ))
}

/// Variante de git-lfs ≥ 3.6: el aviso se imprime con `printf` en vez de `echo` (mismo hook, otro texto).
pub fn lfs_hook_text_printf(name: &str) -> Option<String> {
    lfs_hook_text(name)?;
    Some(format!(
        "#!/bin/sh\ncommand -v git-lfs >/dev/null 2>&1 || {{ printf >&2 \"\\n%s\\n\\n\" \"This repository is configured for Git LFS but 'git-lfs' was not found on your path. If you no longer wish to use Git LFS, remove this hook by deleting the '{name}' file in the hooks directory (set by 'core.hookspath'; usually '.git/hooks').\"; exit 2; }}\ngit lfs {name} \"$@\"\n"
    ))
}

/// ¿`content` es exactamente el hook que genera git-lfs para `name` (en alguna de las versiones conocidas)? Se compara
/// completo, ignorando saltos de línea CRLF y blancos finales. Si git-lfs cambia el texto otra vez, el hook deja de
/// reconocerse y se trata como cualquier otro (pide confianza / no se oculta): falla hacia el lado seguro.
pub fn is_lfs_hook(name: &str, content: &str) -> bool {
    let c = content.replace("\r\n", "\n");
    let c = c.trim_end();
    [lfs_hook_text(name), lfs_hook_text_printf(name)].into_iter().flatten().any(|t| c == t.trim_end())
}

async fn collect_risks(root: &Path) -> Result<Vec<String>> {
    let out = executor::read(root, &["config", "--list", "--show-scope", "-z"]).await?;
    let mut risks = risky_config(&out);
    risks.extend(risky_hooks(root).await);
    risks.sort();
    risks.dedup();
    Ok(risks)
}

fn message(risks: &[String]) -> String {
    if risks.is_empty() {
        return "Este repositorio no define comandos propios (hooks, filtros ni ajustes que ejecuten programas).".to_string();
    }
    let mut m = String::from("Este repositorio define comandos que git ejecutaría al usarlo:");
    for r in risks.iter().take(8) {
        m.push_str("\n• ");
        m.push_str(r);
    }
    if risks.len() > 8 {
        m.push_str(&format!("\n… y {} más", risks.len() - 8));
    }
    m
}

// ───────────────────────── API ─────────────────────────

/// Falla con `untrusted_repo` si el usuario no ha aceptado este repo (para siempre o en esta sesión) con la lista actual de
/// comandos. `root` canonizado.
pub async fn ensure_trusted(root: &Path) -> Result<()> {
    #[cfg(test)]
    if TEST_TRUSTED.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|p| p == root) {
        return Ok(());
    }
    {
        let g = lock();
        if let Some((_, at)) = g.verified.get(root) {
            if at.elapsed() < RECHECK {
                return Ok(());
            }
        }
    }
    let risks = collect_risks(root).await?;
    let fp = if risks.is_empty() { String::new() } else { fingerprint(&risks) };
    let key = key_of(root);
    let mut g = lock();
    let known = g.trusted.get(&key) == Some(&fp) || g.session.get(&key) == Some(&fp);
    if known || (fp.is_empty() && !ask_always(root)) {
        g.verified.insert(root.to_path_buf(), (fp, Instant::now()));
        return Ok(());
    }
    g.verified.remove(root);
    Err(AppError::new("untrusted_repo", message(&risks)))
}

/// Acepta la lista actual del repo. `remember = true`: para siempre (se guarda en disco); `false`: solo hasta cerrar la app.
pub async fn trust_root(root: &Path, remember: bool) -> Result<()> {
    let risks = collect_risks(root).await?;
    let fp = if risks.is_empty() { String::new() } else { fingerprint(&risks) };
    let key = key_of(root);
    let mut g = lock();
    if remember {
        g.session.remove(&key);
        g.trusted.insert(key, fp.clone());
        persist(&g.trusted);
    } else {
        g.session.insert(key, fp.clone());
    }
    g.verified.insert(root.to_path_buf(), (fp, Instant::now()));
    Ok(())
}

/// Tras una acción explícita del usuario sobre un repo que YA aceptó (editar un hook, instalar LFS): la lista cambia por
/// decisión suya y no hay que volver a preguntar; se actualiza la huella donde estuviera aceptado (disco o sesión). Si el
/// repo no estaba aceptado no se hace nada. Los errores no se propagan.
pub async fn refresh_after_user_change(root: &Path) {
    let Ok(risks) = collect_risks(root).await else { return };
    let fp = if risks.is_empty() { String::new() } else { fingerprint(&risks) };
    let key = key_of(root);
    let mut g = lock();
    if let Some(v) = g.trusted.get_mut(&key) {
        *v = fp.clone();
        persist(&g.trusted);
    } else if let Some(v) = g.session.get_mut(&key) {
        *v = fp.clone();
    } else {
        return;
    }
    g.verified.insert(root.to_path_buf(), (fp, Instant::now()));
}

/// Olvida la comprobación reciente (para que el siguiente comando recalcule la lista).
#[cfg(test)]
pub fn forget_cache_for_tests(root: &Path) {
    lock().verified.remove(root);
}

/// El usuario confía en este repo. `remember`: «Sí, no volver a preguntar» (true) o «Sí, solo esta vez» (false).
#[tauri::command]
pub async fn trust_repo(path: String, remember: bool) -> Result<()> {
    let root = path_guard::open_repo_root_untrusted(&path).await?;
    trust_root(&root, remember).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sh(dir: &Path, args: &[&str]) {
        let o = std::process::Command::new("git").args(args).current_dir(dir).output().unwrap();
        assert!(o.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&o.stderr));
    }

    fn init() -> (tempfile::TempDir, PathBuf) {
        let td = tempfile::tempdir().unwrap();
        sh(td.path(), &["init", "-q", "-b", "main"]);
        sh(td.path(), &["config", "user.name", "Test"]);
        sh(td.path(), &["config", "user.email", "t@example.com"]);
        let root = std::fs::canonicalize(td.path()).unwrap();
        (td, root)
    }

    #[test]
    fn claves_peligrosas_y_benignas() {
        for (k, v) in [
            ("core.sshCommand", "touch /tmp/x"),
            ("core.hooksPath", "/tmp/h"),
            ("core.pager", "evil"),
            ("credential.helper", "!evil"),
            ("credential.https://github.com.helper", "evil"),
            ("filter.x.clean", "evil %f"),
            ("filter.lfs.smudge", "git-lfs smudge -- %f"),
            ("diff.ev.textconv", "evil"),
            ("diff.external", "evil"),
            ("merge.m.driver", "evil %A"),
            ("gpg.program", "evil"),
            ("gpg.ssh.program", "evil"),
            ("remote.origin.uploadpack", "evil"),
            ("remote.origin.vcs", "evil"),
            ("pager.log", "evil"),
            ("include.path", "../evil"),
            ("includeIf.gitdir:/x/.path", "../evil"),
            ("protocol.ext.allow", "always"),
            ("submodule.s.update", "!evil"),
            ("url.ext::sh -c evil.insteadOf", "https://x/"),
            ("lfs.customtransfer.x.path", "evil"),
            ("core.alternateRefsCommand", "evil"),
        ] {
            assert!(is_dangerous(k, v), "{k} debería marcarse");
        }
        for (k, v) in [
            ("user.name", "x"),
            ("user.email", "x@y"),
            ("core.autocrlf", "true"),
            ("core.fsmonitor", "false"),
            ("remote.origin.url", "https://x/y.git"),
            ("branch.main.remote", "origin"),
            ("commit.gpgsign", "false"),
            ("protocol.file.allow", "user"),
            ("submodule.s.update", "checkout"),
            ("core.sshCommand", ""),
            ("diff.tool", "vimdiff"),
            ("gitflow.branch.master", "main"),
        ] {
            assert!(!is_dangerous(k, v), "{k} no debería marcarse");
        }
    }

    #[test]
    fn solo_cuenta_la_config_del_repo() {
        let out = "global\0core.sshCommand\nssh -i x\0local\0core.autocrlf\ntrue\0local\0core.sshCommand\ntouch /tmp/x\0command\0core.pager\ncat\0";
        assert_eq!(risky_config(out), vec!["core.sshCommand = touch /tmp/x".to_string()]);
        assert!(risky_config("").is_empty());
        assert!(risky_config("local\0core.bare\0").is_empty());
    }

    #[tokio::test]
    async fn repo_sin_comandos_no_pregunta_en_modo_de_test_normal() {
        // (en producción SIEMPRE pregunta: ver `siempre_pregunta_aunque_no_haya_comandos`)
        let (_td, root) = init();
        ensure_trusted(&root).await.unwrap();
    }

    #[tokio::test]
    async fn siempre_pregunta_aunque_no_haya_comandos() {
        let (_td, root) = init();
        test_strict(&root);
        let e = ensure_trusted(&root).await.unwrap_err();
        assert_eq!(e.code, "untrusted_repo");
        assert!(e.message.contains("no define comandos propios"), "{}", e.message);
        // «Sí, solo esta vez»: vale en esta sesión
        trust_root(&root, false).await.unwrap();
        forget_cache_for_tests(&root);
        ensure_trusted(&root).await.unwrap();
    }

    #[tokio::test]
    async fn solo_esta_vez_y_siempre_se_guardan_en_sitios_distintos() {
        let (_td, root) = init();
        let key = key_of(&root);
        test_strict(&root);
        trust_root(&root, false).await.unwrap();
        {
            let g = lock();
            assert!(g.session.contains_key(&key) && !g.trusted.contains_key(&key), "solo esta vez no debe guardarse en disco");
        }
        trust_root(&root, true).await.unwrap();
        {
            let g = lock();
            assert!(g.trusted.contains_key(&key) && !g.session.contains_key(&key), "siempre se guarda y sale de la sesión");
        }
        forget_cache_for_tests(&root);
        ensure_trusted(&root).await.unwrap();
    }

    #[tokio::test]
    async fn config_peligrosa_pide_confianza_y_se_recuerda() {
        let (_td, root) = init();
        sh(&root, &["config", "core.sshCommand", "touch /tmp/caesargit-pwn"]);
        let e = ensure_trusted(&root).await.unwrap_err();
        assert_eq!(e.code, "untrusted_repo");
        assert!(e.message.contains("core.sshcommand") || e.message.contains("core.sshCommand"), "{}", e.message);
        // aceptar esa lista
        trust_root(&root, true).await.unwrap();
        forget_cache_for_tests(&root);
        ensure_trusted(&root).await.unwrap();
        // una clave peligrosa nueva cambia la lista: vuelve a preguntar
        sh(&root, &["config", "core.pager", "evil"]);
        forget_cache_for_tests(&root);
        assert_eq!(ensure_trusted(&root).await.unwrap_err().code, "untrusted_repo");
    }

    #[tokio::test]
    async fn hook_real_pide_confianza_y_el_sample_no() {
        let (_td, root) = init();
        let hooks = root.join(".git").join("hooks");
        std::fs::create_dir_all(&hooks).unwrap();
        std::fs::write(hooks.join("pre-commit.sample"), "#!/bin/sh\n").unwrap();
        std::fs::write(hooks.join("commit-msg.disabled"), "#!/bin/sh\n").unwrap();
        ensure_trusted(&root).await.unwrap();
        let h = hooks.join("pre-commit");
        std::fs::write(&h, "#!/bin/sh\ntouch /tmp/caesargit-pwn\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&h, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        forget_cache_for_tests(&root);
        let e = ensure_trusted(&root).await.unwrap_err();
        assert_eq!(e.code, "untrusted_repo");
        assert!(e.message.contains("hook: pre-commit"), "{}", e.message);
    }

    #[tokio::test]
    async fn los_hooks_que_genera_git_lfs_no_piden_confianza() {
        let (_td, root) = init();
        let hooks = root.join(".git").join("hooks");
        std::fs::create_dir_all(&hooks).unwrap();
        let mk = |n: &str, text: &str| {
            let h = hooks.join(n);
            std::fs::write(&h, text).unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&h, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
        };
        // las dos variantes conocidas del texto (git-lfs ≤ 3.5 con `echo`, ≥ 3.6 con `printf`)
        for (i, n) in ["post-checkout", "post-commit", "post-merge", "pre-push"].into_iter().enumerate() {
            mk(n, &if i % 2 == 0 { lfs_hook_text(n).unwrap() } else { lfs_hook_text_printf(n).unwrap() });
        }
        forget_cache_for_tests(&root);
        ensure_trusted(&root).await.unwrap();
        // el mismo hook con una línea de más SÍ pide confianza
        mk("pre-push", &format!("{}touch /tmp/caesargit-pwn\n", lfs_hook_text("pre-push").unwrap()));
        forget_cache_for_tests(&root);
        let e = ensure_trusted(&root).await.unwrap_err();
        assert!(e.message.contains("hook: pre-push") && !e.message.contains("post-commit"), "{}", e.message);
    }

    #[tokio::test]
    async fn include_path_pide_confianza() {
        let (_td, root) = init();
        sh(&root, &["config", "include.path", "../evil.cfg"]);
        assert_eq!(ensure_trusted(&root).await.unwrap_err().code, "untrusted_repo");
    }

    #[tokio::test]
    async fn abrir_un_repo_con_config_peligrosa_falla_hasta_confiar() {
        let (_td, root) = init();
        sh(&root, &["config", "filter.x.clean", "touch /tmp/caesargit-pwn"]);
        let p = root.to_string_lossy().into_owned();
        assert_eq!(path_guard::open_repo_root(&p).await.unwrap_err().code, "untrusted_repo");
        trust_repo(p.clone(), true).await.unwrap();
        assert!(path_guard::open_repo_root(&p).await.is_ok());
    }
}
