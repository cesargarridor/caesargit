//! Seguimiento en directo de los hooks de git (pre-commit, commit-msg, pre-push...) para mostrarlos en la interfaz como
//! GitKraken: una barra con el nombre del hook y la última línea que escribe, que se pone verde y desaparece sola si
//! termina bien, y roja (hasta que el usuario la quita, con «View Log») si falla.
//!
//! Los comandos que pueden ejecutar hooks se lanzan con `GIT_TRACE=1`: git escribe en stderr una línea
//! `trace: run_command: … .githooks/pre-commit` cuando empieza cada hook y `run_processes_parallel: done` cuando acaba,
//! con la salida del propio hook entre medias. Aquí se leen esas líneas, se avisa a la interfaz y se **quitan** del
//! stderr que se devuelve (para que los mensajes de error no se llenen de trazas).
use once_cell::sync::OnceCell;
use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use tokio::io::{AsyncRead, AsyncReadExt};

/// Evento hacia la interfaz (`hook-run`). `kind`: `start` | `line` | `end`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HookEvent {
    pub id: u64,
    /// Carpeta del repo (la misma cadena que `RepoInfo.path`).
    pub repo: String,
    pub hook: String,
    pub kind: String,
    pub text: Option<String>,
    pub ok: Option<bool>,
}

type Sink = Box<dyn Fn(HookEvent) + Send + Sync>;
static SINK: OnceCell<Sink> = OnceCell::new();
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

/// Registra quién recibe los eventos (la aplicación los reenvía a la ventana).
pub fn set_sink(f: impl Fn(HookEvent) + Send + Sync + 'static) {
    let _ = SINK.set(Box::new(f));
}

#[cfg(test)]
static TEST_EVENTS: once_cell::sync::Lazy<std::sync::Mutex<Vec<HookEvent>>> = once_cell::sync::Lazy::new(|| std::sync::Mutex::new(Vec::new()));

fn emit(e: HookEvent) {
    #[cfg(test)]
    TEST_EVENTS.lock().unwrap_or_else(|x| x.into_inner()).push(e.clone());
    if let Some(s) = SINK.get() {
        s(e);
    }
}

/// Hooks de cliente que git ejecuta (los del servidor no aplican).
pub(crate) const KNOWN_HOOKS: &[&str] = &[
    "applypatch-msg", "pre-applypatch", "post-applypatch", "pre-commit", "pre-merge-commit", "prepare-commit-msg", "commit-msg",
    "post-commit", "pre-rebase", "post-checkout", "post-merge", "pre-push", "pre-auto-gc", "post-rewrite", "reference-transaction",
    "push-to-checkout", "sendemail-validate",
];

/// Subcomandos de git que pueden ejecutar hooks (solo a esos se les pide la traza).
const HOOK_COMMANDS: &[&str] = &["commit", "merge", "checkout", "switch", "push", "pull", "rebase", "cherry-pick", "revert", "am"];

pub fn command_runs_hooks(subcommand: Option<&str>) -> bool {
    subcommand.is_some_and(|s| HOOK_COMMANDS.contains(&s))
}

/// `13:40:51.759671 run-command.c:657       trace: run_command: …` (marca de tiempo + archivo.c:línea).
fn is_trace_line(l: &str) -> bool {
    let b = l.as_bytes();
    if b.len() < 16 || b[2] != b':' || b[5] != b':' || b[8] != b'.' {
        return false;
    }
    if !b[..8].iter().enumerate().all(|(i, c)| i == 2 || i == 5 || c.is_ascii_digit()) {
        return false;
    }
    let rest = &l[9..];
    let Some((frac, after)) = rest.split_once(' ') else { return false };
    if frac.is_empty() || !frac.bytes().all(|c| c.is_ascii_digit()) {
        return false;
    }
    let tok = after.split_whitespace().next().unwrap_or("");
    tok.contains(".c:") && tok.rsplit(':').next().is_some_and(|n| !n.is_empty() && n.bytes().all(|c| c.is_ascii_digit()))
}

/// Si la línea de traza es el arranque de un hook, devuelve su nombre (`pre-commit`).
fn hook_start(l: &str) -> Option<String> {
    let i = l.find("trace: run_command: ")?;
    let cmd = &l[i + "trace: run_command: ".len()..];
    for tok in cmd.split_whitespace() {
        // variables de entorno delante del programa: GIT_EDITOR=: GIT_INDEX_FILE=.git/index
        let is_env = tok.split_once('=').is_some_and(|(k, _)| !k.is_empty() && k.bytes().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'_'));
        if is_env {
            continue;
        }
        let tok = tok.trim_matches(|c| c == '\'' || c == '"');
        let base = tok.rsplit(['/', '\\']).next().unwrap_or(tok);
        return KNOWN_HOOKS.contains(&base).then(|| base.to_string());
    }
    None
}

/// Quita secuencias de color ANSI (Maven, Spotless...) para mostrar texto limpio.
fn strip_ansi(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        if c == '\u{1b}' {
            if it.peek() == Some(&'[') {
                it.next();
                for n in it.by_ref() {
                    if n.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        out.push(c);
    }
    out
}

/// Estado del hook que se está ejecutando durante UN comando git.
pub struct HookTracker {
    repo: String,
    current: Option<(u64, String)>,
    /// ya llegó `run_processes_parallel: done`: lo que venga después no es del hook
    finished: bool,
}

impl HookTracker {
    pub fn new(repo: &str) -> Self {
        Self { repo: repo.to_string(), current: None, finished: false }
    }

    fn ev(&self, id: u64, hook: &str, kind: &str, text: Option<String>, ok: Option<bool>) {
        emit(HookEvent { id, repo: self.repo.clone(), hook: hook.to_string(), kind: kind.into(), text, ok });
    }

    /// Cierra el hook en curso. No se sabe si falló hasta que el comando termina, por eso el fin se retrasa.
    fn close(&mut self, ok: bool) {
        if let Some((id, hook)) = self.current.take() {
            self.ev(id, &hook, "end", None, Some(ok));
        }
        self.finished = false;
    }

    /// Procesa una línea (sin salto de línea). Devuelve `true` si es traza de git (hay que quitarla del stderr).
    pub fn line(&mut self, l: &str) -> bool {
        if is_trace_line(l) {
            if let Some(hook) = hook_start(l) {
                self.close(true); // el anterior terminó bien: ya empezó otro
                let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
                self.ev(id, &hook, "start", None, None);
                self.current = Some((id, hook));
            } else if l.contains("run_processes_parallel: done") && self.current.is_some() {
                self.finished = true;
            }
            return true;
        }
        if let (Some((id, hook)), false) = (&self.current, self.finished) {
            let t = strip_ansi(l);
            if !t.trim().is_empty() {
                self.ev(*id, hook, "line", Some(t), None);
            }
        }
        false
    }

    /// El comando terminó: el último hook falló si el comando falló.
    pub fn finish(&mut self, command_ok: bool) {
        self.close(command_ok);
    }
}

impl Drop for HookTracker {
    /// Si el comando se cancela (tiempo agotado) con un hook en curso, la interfaz no debe quedarse esperando.
    fn drop(&mut self) {
        self.close(false);
    }
}

/// Lee stderr por líneas, avisa de los hooks y devuelve el stderr SIN las trazas (con tope de tamaño).
pub async fn read_stderr<R: AsyncRead + Unpin>(r: Option<R>, cap: usize, repo: &str) -> std::io::Result<(Vec<u8>, HookTracker)> {
    let mut tracker = HookTracker::new(repo);
    let mut acc: Vec<u8> = Vec::new();
    let Some(mut r) = r else { return Ok((acc, tracker)) };
    let mut buf = [0u8; 4096];
    let mut pending: Vec<u8> = Vec::new();
    let too_big = || std::io::Error::other("la salida de git es demasiado grande");
    let handle = |bytes: Vec<u8>, tracker: &mut HookTracker, acc: &mut Vec<u8>| -> std::io::Result<()> {
        let text = String::from_utf8_lossy(&bytes);
        let t = text.trim_end_matches(['\n', '\r']);
        if !tracker.line(t) {
            acc.extend_from_slice(&bytes);
            if acc.len() > cap {
                return Err(too_big());
            }
        }
        Ok(())
    };
    loop {
        let n = r.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        pending.extend_from_slice(&buf[..n]);
        while let Some(pos) = pending.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = pending.drain(..=pos).collect();
            handle(line, &mut tracker, &mut acc)?;
        }
        if pending.len() > cap {
            return Err(too_big());
        }
    }
    if !pending.is_empty() {
        handle(pending, &mut tracker, &mut acc)?;
    }
    Ok((acc, tracker))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconoce_lineas_de_traza() {
        assert!(is_trace_line("13:40:51.735973 git.c:465               trace: built-in: git commit -m 'feat: x'"));
        assert!(is_trace_line("13:40:53.034577 run-command.c:1549      run_processes_parallel: done"));
        assert!(!is_trace_line("-> Aplicando Spotless..."));
        assert!(!is_trace_line("12:00:00 hora normal en un mensaje de un hook"));
        assert!(!is_trace_line("BUILD OK"));
        assert!(!is_trace_line(""));
    }

    #[test]
    fn detecta_el_arranque_de_un_hook() {
        let l = "13:40:51.759671 run-command.c:657       trace: run_command: GIT_EDITOR=: GIT_INDEX_FILE=.git/index .githooks/pre-commit";
        assert_eq!(hook_start(l).as_deref(), Some("pre-commit"));
        let l2 = "13:40:53.043576 run-command.c:657       trace: run_command: GIT_EDITOR=: .githooks/commit-msg .git/COMMIT_EDITMSG";
        assert_eq!(hook_start(l2).as_deref(), Some("commit-msg"));
        let l3 = "13:40:53.230509 run-command.c:657       trace: run_command: git maintenance run --auto --no-quiet";
        assert_eq!(hook_start(l3), None);
        let l4 = "13:40:53.230509 run-command.c:657       trace: run_command: 'C:/repo/.git/hooks/pre-push' origin url";
        assert_eq!(hook_start(l4).as_deref(), Some("pre-push"));
    }

    #[test]
    fn quita_colores() {
        assert_eq!(strip_ansi("\u{1b}[1;32mBUILD SUCCESS\u{1b}[0m"), "BUILD SUCCESS");
        assert_eq!(strip_ansi("sin color"), "sin color");
    }

    fn eventos_de(repo: &str) -> Vec<HookEvent> {
        TEST_EVENTS.lock().unwrap_or_else(|x| x.into_inner()).iter().filter(|e| e.repo == repo).cloned().collect()
    }

    #[tokio::test]
    async fn hook_correcto_start_lineas_y_fin_ok() {
        let repo = "repo-ok";
        let stderr = "13:00:00.000001 run-command.c:657       trace: run_command: GIT_EDITOR=: .githooks/pre-commit\n-> Aplicando Spotless...\n\u{1b}[32mBUILD OK\u{1b}[0m\n13:00:01.000001 run-command.c:1549      run_processes_parallel: done\n[main abc] msg\n";
        let (acc, mut tr) = read_stderr(Some(stderr.as_bytes()), 1 << 20, repo).await.unwrap();
        tr.finish(true);
        // el stderr devuelto NO lleva trazas, sí lo demás (incluido lo que git escribe tras el hook)
        let acc = String::from_utf8(acc).unwrap();
        assert!(!acc.contains("run_command") && !acc.contains("run_processes_parallel"), "{acc}");
        assert!(acc.contains("-> Aplicando Spotless...") && acc.contains("[main abc] msg"));
        let ev = eventos_de(repo);
        let kinds: Vec<_> = ev.iter().map(|e| e.kind.as_str()).collect();
        assert_eq!(kinds, vec!["start", "line", "line", "end"]);
        assert_eq!(ev[0].hook, "pre-commit");
        assert_eq!(ev[1].text.as_deref(), Some("-> Aplicando Spotless..."));
        assert_eq!(ev[2].text.as_deref(), Some("BUILD OK"), "sin códigos de color");
        assert_eq!(ev[3].ok, Some(true));
        // «[main abc] msg» llegó DESPUÉS de `done`: no es del hook
        assert!(!ev.iter().any(|e| e.text.as_deref() == Some("[main abc] msg")));
    }

    #[tokio::test]
    async fn hook_que_falla_termina_con_ok_false() {
        let repo = "repo-fallo";
        let stderr = "13:00:00.000001 run-command.c:657       trace: run_command: .githooks/pre-commit\nerror: formato incorrecto\n13:00:01.000001 run-command.c:1549      run_processes_parallel: done\n";
        let (_, mut tr) = read_stderr(Some(stderr.as_bytes()), 1 << 20, repo).await.unwrap();
        tr.finish(false);
        let ev = eventos_de(repo);
        assert_eq!(ev.last().unwrap().kind, "end");
        assert_eq!(ev.last().unwrap().ok, Some(false));
    }

    #[tokio::test]
    async fn varios_hooks_seguidos_los_anteriores_acaban_bien() {
        let repo = "repo-varios";
        let stderr = "13:00:00.1 run-command.c:657       trace: run_command: .githooks/pre-commit\nuno\n13:00:00.2 run-command.c:1549      run_processes_parallel: done\n13:00:00.3 run-command.c:657       trace: run_command: .githooks/commit-msg .git/COMMIT_EDITMSG\ndos\n13:00:00.4 run-command.c:1549      run_processes_parallel: done\n";
        let (_, mut tr) = read_stderr(Some(stderr.as_bytes()), 1 << 20, repo).await.unwrap();
        tr.finish(false); // el comando falló: solo el ÚLTIMO hook cuenta como fallido
        let ends: Vec<_> = eventos_de(repo).into_iter().filter(|e| e.kind == "end").map(|e| (e.hook, e.ok)).collect();
        assert_eq!(ends, vec![("pre-commit".to_string(), Some(true)), ("commit-msg".to_string(), Some(false))]);
    }

    #[tokio::test]
    async fn sin_hooks_no_hay_eventos_y_el_stderr_pasa_intacto() {
        let repo = "repo-sin-hooks";
        let stderr = "warning: algo\nfatal: otra cosa\n";
        let (acc, mut tr) = read_stderr(Some(stderr.as_bytes()), 1 << 20, repo).await.unwrap();
        tr.finish(false);
        assert_eq!(String::from_utf8(acc).unwrap(), stderr);
        assert!(eventos_de(repo).is_empty());
    }

    #[tokio::test]
    async fn respeta_el_tope_de_tamano() {
        let big = "x".repeat(5000) + "\n";
        assert!(read_stderr(Some(big.as_bytes()), 1000, "r").await.is_err());
    }

    /// Con git de verdad: un commit con pre-commit y commit-msg emite sus eventos y la salida de los hooks.
    #[tokio::test]
    async fn commit_real_con_hooks() {
        let td = tempfile::tempdir().unwrap();
        let d = std::fs::canonicalize(td.path()).unwrap();
        let sh = |args: &[&str]| assert!(std::process::Command::new("git").args(args).current_dir(&d).output().unwrap().status.success(), "{args:?}");
        sh(&["init", "-q", "-b", "main"]);
        sh(&["config", "user.name", "T"]);
        sh(&["config", "user.email", "t@x.com"]);
        sh(&["config", "core.hooksPath", ".githooks"]);
        std::fs::create_dir_all(d.join(".githooks")).unwrap();
        let mk = |n: &str, body: &str| {
            let p = d.join(".githooks").join(n);
            std::fs::write(&p, format!("#!/bin/sh\n{body}\n")).unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
        };
        mk("pre-commit", "echo '-> Aplicando Spotless...' >&2\necho 'BUILD OK' >&2");
        mk("commit-msg", "echo 'mensaje valido' >&2");
        std::fs::write(d.join("a.txt"), "a").unwrap();
        crate::git::executor::write(&d, &["add", "a.txt"]).await.unwrap();
        crate::git::executor::write(&d, &["commit", "-m", "feat: x"]).await.unwrap();
        let repo = d.to_string_lossy().into_owned();
        let ev = eventos_de(&repo);
        let hooks: Vec<_> = ev.iter().filter(|e| e.kind == "start").map(|e| e.hook.as_str()).collect();
        assert_eq!(hooks, vec!["pre-commit", "commit-msg"], "{ev:?}");
        assert!(ev.iter().any(|e| e.text.as_deref() == Some("-> Aplicando Spotless...")), "{ev:?}");
        assert!(ev.iter().filter(|e| e.kind == "end").all(|e| e.ok == Some(true)), "{ev:?}");
    }

    /// Con git de verdad: un pre-commit que falla deja el commit rechazado y el evento de fin con ok=false.
    #[tokio::test]
    async fn commit_real_con_hook_que_falla() {
        let td = tempfile::tempdir().unwrap();
        let d = std::fs::canonicalize(td.path()).unwrap();
        let sh = |args: &[&str]| assert!(std::process::Command::new("git").args(args).current_dir(&d).output().unwrap().status.success(), "{args:?}");
        sh(&["init", "-q", "-b", "main"]);
        sh(&["config", "user.name", "T"]);
        sh(&["config", "user.email", "t@x.com"]);
        sh(&["config", "core.hooksPath", ".githooks"]);
        std::fs::create_dir_all(d.join(".githooks")).unwrap();
        let p = d.join(".githooks").join("pre-commit");
        std::fs::write(&p, "#!/bin/sh\necho 'Spotless encontro problemas' >&2\nexit 1\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        std::fs::write(d.join("a.txt"), "a").unwrap();
        crate::git::executor::write(&d, &["add", "a.txt"]).await.unwrap();
        let r = crate::git::executor::write(&d, &["commit", "-m", "feat: x"]).await;
        assert!(r.is_err(), "el commit debía rechazarse");
        let ev = eventos_de(&d.to_string_lossy());
        assert!(ev.iter().any(|e| e.text.as_deref() == Some("Spotless encontro problemas")), "{ev:?}");
        let end = ev.iter().rev().find(|e| e.kind == "end").unwrap();
        assert_eq!((end.hook.as_str(), end.ok), ("pre-commit", Some(false)));
        // el mensaje de error de git NO se llena de trazas
        assert!(!r.unwrap_err().message.contains("run_command"));
    }
}
