//! Construcción de parches para stage/unstage/discard por hunk o líneas (agente B).
use super::models::{DiffFile, DiffHunk};

fn header(file: &DiffFile) -> String {
    let old = file.old_path.as_deref().unwrap_or(&file.path);
    format!("diff --git a/{old} b/{p}\n--- a/{old}\n+++ b/{p}\n", old = old, p = file.path)
}

fn hunk_of(file: &DiffFile, idx: usize) -> Result<&DiffHunk, String> {
    file.hunks.get(idx).ok_or_else(|| format!("hunk {idx} fuera de rango"))
}

fn prefix(kind: &str) -> char {
    match kind {
        "add" => '+',
        "del" => '-',
        _ => ' ',
    }
}

/// Parche de un hunk completo. Aplicar: stage = `apply --cached`; unstage = `apply --cached --reverse`
/// (sobre el diff staged); discard = `apply --reverse` (worktree, diff unstaged).
pub fn build_hunk_patch(file: &DiffFile, hunk_index: usize) -> Result<String, String> {
    let h = hunk_of(file, hunk_index)?;
    let mut out = header(file);
    out.push_str(&h.header);
    out.push('\n');
    for l in &h.lines {
        out.push(prefix(&l.kind));
        out.push_str(&l.content);
        out.push('\n');
    }
    Ok(out)
}

/// Parche con solo las líneas seleccionadas (índices dentro de `hunk.lines`).
/// `reverse=false` (stage, diff unstaged): add no seleccionado se omite, del no seleccionado pasa a contexto.
/// `reverse=true` (unstage, diff staged, se aplica con `--reverse`): add no seleccionado pasa a contexto,
/// del no seleccionado se omite. Aplicar con `git apply --cached --recount [--reverse]`.
pub fn build_lines_patch(
    file: &DiffFile,
    hunk_index: usize,
    selected: &[u32],
    reverse: bool,
) -> Result<String, String> {
    let h = hunk_of(file, hunk_index)?;
    let mut body = String::new();
    let (mut old_n, mut new_n, mut changes) = (0u32, 0u32, 0u32);
    for (i, l) in h.lines.iter().enumerate() {
        let sel = selected.contains(&(i as u32));
        let kind = match (l.kind.as_str(), sel) {
            ("ctx", _) => "ctx",
            ("add", true) | ("del", true) => l.kind.as_str(),
            ("add", false) => if reverse { "ctx" } else { continue },
            ("del", false) => if reverse { continue } else { "ctx" },
            _ => continue,
        };
        if kind != "ctx" {
            changes += 1;
        }
        match kind {
            "add" => new_n += 1,
            "del" => old_n += 1,
            _ => {
                old_n += 1;
                new_n += 1;
            }
        }
        body.push(prefix(kind));
        body.push_str(&l.content);
        body.push('\n');
    }
    if changes == 0 {
        return Err("ninguna línea modificada seleccionada".into());
    }
    let mut out = header(file);
    out.push_str(&format!("@@ -{},{} +{},{} @@\n", h.old_start, old_n, h.new_start, new_n));
    out.push_str(&body);
    Ok(out)
}

// ---------------------------------------------------------------- selección parcial (por caracteres)

/// Selección dentro de una línea del hunk: `from..to` en caracteres (puntos de código) del contenido; `None` = línea entera.
#[derive(Debug, Clone, serde::Deserialize)]
pub struct LineSel {
    pub index: u32,
    pub from: Option<u32>,
    pub to: Option<u32>,
}

type Range = Option<(usize, usize)>;

fn in_range(r: Range, p: usize) -> bool {
    matches!(r, Some((a, b)) if a <= p && p < b)
}
fn overlaps(r: Range, a: usize, b: usize) -> bool {
    matches!(r, Some((x, y)) if a < y && x < b)
}

/// Trocea en palabras / espacios / signos, y parte además en los límites de la selección (para poder seleccionar medias palabras).
fn tokens(s: &[char], cuts: &[usize]) -> Vec<(usize, usize)> {
    let class = |c: char| if c.is_alphanumeric() || c == '_' { 1 } else if c.is_whitespace() { 2 } else { 0 };
    let mut out = Vec::new();
    let mut i = 0;
    while i < s.len() {
        let mut j = i + 1;
        let k = class(s[i]);
        if k != 0 {
            while j < s.len() && class(s[j]) == k {
                j += 1;
            }
        }
        // parte en los cortes
        let mut start = i;
        for &c in cuts {
            if c > start && c < j {
                out.push((start, c));
                start = c;
            }
        }
        out.push((start, j));
        i = j;
    }
    out
}

/// Operación de diferencia con rangos absolutos de caracteres.
enum Op {
    Eq(usize, usize),  // rango en `old` (igual en new)
    Del(usize, usize), // rango en `old`
    Ins(usize, usize), // rango en `new`
}

/// LCS entre dos listas de tokens (rangos de `o`/`n`). `None` si es demasiado grande.
fn lcs(o: &[char], n: &[char], ot: &[(usize, usize)], nt: &[(usize, usize)]) -> Option<Vec<Op>> {
    let (tn, tm) = (ot.len(), nt.len());
    if tn.saturating_mul(tm) > 4_000_000 {
        return None;
    }
    let eq = |a: usize, b: usize| o[ot[a].0..ot[a].1] == n[nt[b].0..nt[b].1];
    let w = tm + 1;
    let mut dp = vec![0u32; (tn + 1) * w];
    for i in (0..tn).rev() {
        for j in (0..tm).rev() {
            dp[i * w + j] = if eq(i, j) { dp[(i + 1) * w + j + 1] + 1 } else { dp[(i + 1) * w + j].max(dp[i * w + j + 1]) };
        }
    }
    let (mut i, mut j) = (0, 0);
    let mut ops = Vec::new();
    while i < tn || j < tm {
        if i < tn && j < tm && eq(i, j) {
            ops.push(Op::Eq(ot[i].0, ot[i].1));
            i += 1;
            j += 1;
        } else if j < tm && (i == tn || dp[i * w + j + 1] >= dp[(i + 1) * w + j]) {
            ops.push(Op::Ins(nt[j].0, nt[j].1));
            j += 1;
        } else {
            ops.push(Op::Del(ot[i].0, ot[i].1));
            i += 1;
        }
    }
    Some(ops)
}

/// Texto resultante de aplicar a `old` solo los cambios (hacia `new`) que caen dentro de las selecciones.
/// `sel_old` selecciona caracteres de `old` (borrados), `sel_new` caracteres de `new` (insertados).
/// Con selección completa de ambos devuelve `new`; sin selección, `old`.
pub fn merge_selected(old: &str, new: &str, sel_old: Range, sel_new: Range) -> String {
    let o: Vec<char> = old.chars().collect();
    let n: Vec<char> = new.chars().collect();
    // 1) diferencia por palabras
    let coarse = match lcs(&o, &n, &tokens(&o, &[]), &tokens(&n, &[])) {
        Some(v) => v,
        None => vec![Op::Del(0, o.len()), Op::Ins(0, n.len())],
    };
    // 2) agrupa en regiones (tramos seguidos de Del/Ins) y refina por caracteres las que la selección corta por dentro
    let mut ops: Vec<Op> = Vec::new();
    let mut k = 0;
    while k < coarse.len() {
        if let Op::Eq(a, b) = coarse[k] {
            ops.push(Op::Eq(a, b));
            k += 1;
            continue;
        }
        let (mut oa, mut ob, mut na, mut nb) = (usize::MAX, 0usize, usize::MAX, 0usize);
        while k < coarse.len() {
            match coarse[k] {
                Op::Del(a, b) => { oa = oa.min(a); ob = ob.max(b); }
                Op::Ins(a, b) => { na = na.min(a); nb = nb.max(b); }
                Op::Eq(..) => break,
            }
            k += 1;
        }
        // posiciones de la región aunque solo haya un lado
        let opos = if oa == usize::MAX { 0 } else { oa };
        let _ = opos;
        let contains = |r: Range, a: usize, b: usize| matches!(r, Some((x, y)) if x <= a && b <= y);
        let cuts = (oa != usize::MAX && overlaps(sel_old, oa, ob) && !contains(sel_old, oa, ob))
            || (na != usize::MAX && overlaps(sel_new, na, nb) && !contains(sel_new, na, nb));
        let mut done = false;
        if cuts && oa != usize::MAX && na != usize::MAX {
            let (os, ns) = (&o[oa..ob], &n[na..nb]);
            let ot: Vec<(usize, usize)> = (0..os.len()).map(|i| (i, i + 1)).collect();
            let nt: Vec<(usize, usize)> = (0..ns.len()).map(|i| (i, i + 1)).collect();
            if let Some(fine) = lcs(os, ns, &ot, &nt) {
                for op in fine {
                    ops.push(match op {
                        Op::Eq(a, b) => Op::Eq(a + oa, b + oa),
                        Op::Del(a, b) => Op::Del(a + oa, b + oa),
                        Op::Ins(a, b) => Op::Ins(a + na, b + na),
                    });
                }
                done = true;
            }
        }
        if !done {
            if oa != usize::MAX { ops.push(Op::Del(oa, ob)); }
            if na != usize::MAX { ops.push(Op::Ins(na, nb)); }
        }
    }
    // 3) aplica: Eq se conserva; Del/Ins solo si caen dentro de la selección
    // oi/ni = posición en old/new donde empieza el tramo de cambios actual (tras el último trozo igual)
    let (mut oi, mut ni) = (0usize, 0usize);
    let mut out = String::new();
    for op in ops {
        match op {
            Op::Eq(a, b) => {
                out.extend(o[a..b].iter());
                oi = b;
                ni += b - a;
            }
            Op::Del(a, b) => {
                if !in_range(sel_new, ni) {
                    // solo se borran los caracteres seleccionados (si hay selección en el lado viejo)
                    for c in a..b {
                        if !in_range(sel_old, c) {
                            out.push(o[c]);
                        }
                    }
                }
            }
            Op::Ins(a, b) => {
                let all = in_range(sel_old, oi);
                for c in a..b {
                    if all || in_range(sel_new, c) {
                        out.push(n[c]);
                    }
                }
            }
        }
    }
    out
}

/// Quita de `s` los caracteres de la selección.
fn remove_range(s: &str, r: (usize, usize)) -> String {
    s.chars().enumerate().filter(|(i, _)| *i < r.0 || *i >= r.1).map(|(_, c)| c).collect()
}
/// Se queda solo con los caracteres de la selección.
fn keep_range(s: &str, r: (usize, usize)) -> String {
    s.chars().enumerate().filter(|(i, _)| *i >= r.0 && *i < r.1).map(|(_, c)| c).collect()
}

#[derive(Clone)]
struct PL {
    kind: String,
    content: String,
    sel: bool,
}

/// Parche para stage/unstage de selecciones de líneas completas y/o de PARTES de una línea.
/// Mismos convenios que `build_lines_patch` (`reverse` = unstage, se aplica con `--reverse`).
pub fn build_selection_patch(file: &DiffFile, hunk_index: usize, sels: &[LineSel], reverse: bool) -> Result<String, String> {
    let h = hunk_of(file, hunk_index)?;
    let lines: Vec<PL> = h.lines.iter().map(|l| PL { kind: l.kind.clone(), content: l.content.clone(), sel: false }).collect();
    let clen = |i: usize| lines[i].content.chars().count();
    // rango por línea: None = no seleccionada
    let mut rng: Vec<Range> = vec![None; lines.len()];
    for s in sels {
        let i = s.index as usize;
        if i >= lines.len() {
            return Err(format!("línea {i} fuera de rango"));
        }
        if lines[i].kind == "ctx" {
            continue;
        }
        let len = clen(i);
        rng[i] = match (s.from, s.to) {
            (Some(a), Some(b)) => {
                let (a, b) = ((a as usize).min(len), (b as usize).min(len));
                if b <= a && len > 0 {
                    continue;
                }
                Some((a, b))
            }
            _ => Some((0, len)),
        };
    }
    let whole = |i: usize| matches!(rng[i], Some((0, b)) if b == clen(i));

    // emparejado de líneas borradas/añadidas de un mismo bloque: la k-ésima borrada con la k-ésima añadida
    let mut pair_of: Vec<Option<usize>> = vec![None; lines.len()];
    let mut i = 0;
    while i < lines.len() {
        if lines[i].kind == "ctx" {
            i += 1;
            continue;
        }
        let s = i;
        while i < lines.len() && lines[i].kind != "ctx" {
            i += 1;
        }
        let dels: Vec<usize> = (s..i).filter(|&k| lines[k].kind == "del").collect();
        let adds: Vec<usize> = (s..i).filter(|&k| lines[k].kind == "add").collect();
        for (d, a) in dels.iter().zip(adds.iter()) {
            pair_of[*d] = Some(*a);
            pair_of[*a] = Some(*d);
        }
    }

    // cada línea original tiene su «hueco» en el parche (así el orden de las líneas se conserva)
    let mut slots: Vec<Vec<PL>> = vec![Vec::new(); lines.len()];
    let mut done = vec![false; lines.len()];
    for i in 0..lines.len() {
        if done[i] {
            continue;
        }
        let l = &lines[i];
        if l.kind == "ctx" {
            slots[i].push(l.clone());
            continue;
        }
        let partner = pair_of[i];
        let any_sel = rng[i].is_some() || partner.map(|p| rng[p].is_some()).unwrap_or(false);
        let partial = (rng[i].is_some() && !whole(i)) || partner.map(|p| rng[p].is_some() && !whole(p)).unwrap_or(false);
        if !any_sel || !partial {
            // caso normal: línea completa (o sin seleccionar)
            slots[i].push(PL { kind: l.kind.clone(), content: l.content.clone(), sel: rng[i].is_some() });
            continue;
        }
        match partner {
            Some(p) => {
                let (d, a) = if l.kind == "del" { (i, p) } else { (p, i) };
                done[d] = true;
                done[a] = true;
                let (sd, sa) = (rng[d], rng[a]);
                let (dc, ac) = (&lines[d].content, &lines[a].content);
                if !reverse {
                    // índice: viejo -> resultado parcial
                    let r = merge_selected(dc, ac, sd, sa);
                    slots[d].push(PL { kind: "del".into(), content: dc.clone(), sel: true });
                    slots[a].push(PL { kind: "add".into(), content: r, sel: true });
                } else {
                    // índice actual (= añadida) -> revertir solo lo seleccionado hacia la borrada
                    let x = merge_selected(ac, dc, sa, sd);
                    slots[d].push(PL { kind: "del".into(), content: x, sel: true });
                    slots[a].push(PL { kind: "add".into(), content: ac.clone(), sel: true });
                }
            }
            None => {
                done[i] = true;
                let r = rng[i].unwrap();
                if l.kind == "add" {
                    if !reverse {
                        slots[i].push(PL { kind: "add".into(), content: keep_range(&l.content, r), sel: true });
                    } else {
                        slots[i].push(PL { kind: "del".into(), content: remove_range(&l.content, r), sel: true });
                        slots[i].push(PL { kind: "add".into(), content: l.content.clone(), sel: true });
                    }
                } else if !reverse {
                    slots[i].push(PL { kind: "del".into(), content: l.content.clone(), sel: true });
                    slots[i].push(PL { kind: "add".into(), content: remove_range(&l.content, r), sel: true });
                } else {
                    slots[i].push(PL { kind: "del".into(), content: keep_range(&l.content, r), sel: true });
                }
            }
        }
    }

    let out: Vec<PL> = slots.into_iter().flatten().collect();
    let mut body = String::new();
    let (mut old_n, mut new_n, mut changes) = (0u32, 0u32, 0u32);
    for l in &out {
        let kind = match (l.kind.as_str(), l.sel) {
            ("ctx", _) => "ctx",
            ("add", true) | ("del", true) => l.kind.as_str(),
            ("add", false) => if reverse { "ctx" } else { continue },
            ("del", false) => if reverse { continue } else { "ctx" },
            _ => continue,
        };
        if kind != "ctx" {
            changes += 1;
        }
        match kind {
            "add" => new_n += 1,
            "del" => old_n += 1,
            _ => {
                old_n += 1;
                new_n += 1;
            }
        }
        body.push(prefix(kind));
        body.push_str(&l.content);
        body.push('\n');
    }
    if changes == 0 {
        return Err("ninguna línea modificada seleccionada".into());
    }
    let mut res = header(file);
    res.push_str(&format!("@@ -{},{} +{},{} @@\n", h.old_start, old_n, h.new_start, new_n));
    res.push_str(&body);
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::models::DiffLine;

    fn l(kind: &str, c: &str) -> DiffLine {
        DiffLine { kind: kind.into(), content: c.into(), old_no: None, new_no: None, words: None }
    }

    fn file() -> DiffFile {
        DiffFile {
            path: "f.txt".into(),
            old_path: None,
            status: "M".into(),
            additions: 2,
            deletions: 1,
            binary: false,
            hunks: vec![DiffHunk {
                header: "@@ -1,3 +1,4 @@".into(),
                old_start: 1,
                old_lines: 3,
                new_start: 1,
                new_lines: 4,
                lines: vec![l("ctx", "a"), l("del", "b"), l("add", "B"), l("add", "C"), l("ctx", "d")],
            }],
        }
    }

    #[test]
    fn hunk() {
        let p = build_hunk_patch(&file(), 0).unwrap();
        assert_eq!(
            p,
            "diff --git a/f.txt b/f.txt\n--- a/f.txt\n+++ b/f.txt\n@@ -1,3 +1,4 @@\n a\n-b\n+B\n+C\n d\n"
        );
        assert!(build_hunk_patch(&file(), 1).is_err());
    }

    #[test]
    fn lines_stage() {
        // seleccionar solo "+B" (idx 2): del b -> ctx, +C omitido
        let p = build_lines_patch(&file(), 0, &[2], false).unwrap();
        assert!(p.ends_with("@@ -1,3 +1,4 @@\n a\n b\n+B\n d\n"));
        // old: a,b,d=3 ; new: a,b,B,d=4
    }

    #[test]
    fn lines_unstage() {
        // seleccionar solo "-b" (idx 1): +B, +C -> ctx
        let p = build_lines_patch(&file(), 0, &[1], true).unwrap();
        assert!(p.ends_with("@@ -1,5 +1,4 @@\n a\n-b\n B\n C\n d\n"));
        // unselected del omitido en reverse
        let p = build_lines_patch(&file(), 0, &[3], true).unwrap();
        assert!(p.ends_with("@@ -1,3 +1,4 @@\n a\n B\n+C\n d\n"));
    }

    #[test]
    fn lines_empty_selection() {
        assert!(build_lines_patch(&file(), 0, &[0, 4], false).is_err());
    }

    // ---- selección parcial: unitarios y contra git de verdad ----

    #[test]
    fn merge_extremos() {
        let pares = [
            ("let x = 1;", "let x = 1 + 2 + 3;"),
            ("hola mundo", "adios mundo cruel"),
            ("", "nuevo"),
            ("viejo", ""),
            ("a b c", "a b c"),
            ("fooBar(1, 2)", "fooBaz(1, 2, 3)"),
            ("añade ñandú", "añade ñandú y más"),
        ];
        for (o, n) in pares {
            let (lo, ln) = (o.chars().count(), n.chars().count());
            assert_eq!(merge_selected(o, n, Some((0, lo)), Some((0, ln))), n, "todo: {o:?}->{n:?}");
            assert_eq!(merge_selected(o, n, None, None), o, "nada: {o:?}->{n:?}");
        }
    }

    #[test]
    fn merge_parte() {
        // "let x = 1;" -> "let x = 1 + 2 + 3;": elegir solo " + 2" (9..13 de la nueva)
        assert_eq!(merge_selected("let x = 1;", "let x = 1 + 2 + 3;", None, Some((9, 13))), "let x = 1 + 2;");
        // media palabra
        assert_eq!(merge_selected("fooBar", "fooBaz", None, Some((5, 6))), "fooBaz");
        // solo una parte de lo borrado
        assert_eq!(merge_selected("hello world", "", Some((0, 6)), None), "world");
    }

    use std::io::Write;
    use std::process::{Command, Stdio};

    fn git(dir: &std::path::Path, args: &[&str]) -> String {
        let o = Command::new("git")
            .arg("-C")
            .arg(dir)
            .args(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false"])
            .args(args)
            .output()
            .expect("git");
        assert!(o.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&o.stderr));
        String::from_utf8_lossy(&o.stdout).into_owned()
    }

    /// Repo con `old` confirmado y `new` en el worktree; aplica la selección con git de verdad y devuelve (índice, worktree).
    fn probar(old: &str, new: &str, unstage: bool, sels: &[LineSel]) -> (String, String) {
        let td = tempfile::tempdir().unwrap();
        let d = td.path();
        git(d, &["init", "-q"]);
        std::fs::write(d.join("f.txt"), old).unwrap();
        git(d, &["add", "."]);
        git(d, &["commit", "-qm", "base"]);
        std::fs::write(d.join("f.txt"), new).unwrap();
        if unstage {
            git(d, &["add", "f.txt"]);
        }
        let mut a = vec!["diff", "--no-color"];
        if unstage {
            a.push("--cached");
        }
        let out = git(d, &a);
        let f = crate::git::parsers::parse_diff(&out).into_iter().next().unwrap();
        let patch = build_selection_patch(&f, 0, sels, unstage).unwrap();
        let mut args = vec!["apply", "--cached", "--recount"];
        if unstage {
            args.push("--reverse");
        }
        args.push("-");
        let mut c = Command::new("git").arg("-C").arg(d).args(&args).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
        c.stdin.take().unwrap().write_all(patch.as_bytes()).unwrap();
        let o = c.wait_with_output().unwrap();
        assert!(o.status.success(), "apply falló: {}\nparche:\n{patch}", String::from_utf8_lossy(&o.stderr));
        let idx = git(d, &["show", ":f.txt"]);
        let wt = std::fs::read_to_string(d.join("f.txt")).unwrap();
        (idx, wt)
    }
    fn sel(index: u32, from: u32, to: u32) -> LineSel {
        LineSel { index, from: Some(from), to: Some(to) }
    }
    fn all(index: u32) -> LineSel {
        LineSel { index, from: None, to: None }
    }

    #[test]
    fn git_stage_parte_de_linea_modificada() {
        let (idx, wt) = probar("a\nlet x = 1;\nc\n", "a\nlet x = 1 + 2 + 3;\nc\n", false, &[sel(2, 9, 13)]);
        assert_eq!(idx, "a\nlet x = 1 + 2;\nc\n");
        assert_eq!(wt, "a\nlet x = 1 + 2 + 3;\nc\n"); // el worktree no se toca
    }

    #[test]
    fn git_stage_media_palabra() {
        let (idx, _) = probar("a\nfooBar();\nc\n", "a\nfooBaz();\nc\n", false, &[sel(2, 5, 6)]);
        assert_eq!(idx, "a\nfooBaz();\nc\n");
    }

    #[test]
    fn git_stage_linea_entera_y_todo() {
        let (idx, _) = probar("a\nold\nc\n", "a\nnew\nc\n", false, &[all(1), all(2)]);
        assert_eq!(idx, "a\nnew\nc\n");
        let (idx, _) = probar("a\nold\nc\n", "a\nnew\nc\n", false, &[sel(1, 0, 3), sel(2, 0, 3)]);
        assert_eq!(idx, "a\nnew\nc\n");
    }

    #[test]
    fn git_stage_parte_de_linea_nueva_sin_pareja() {
        let (idx, _) = probar("a\nc\n", "a\nhello world\nc\n", false, &[sel(1, 0, 5)]);
        assert_eq!(idx, "a\nhello\nc\n");
        let (idx, _) = probar("a\nc\n", "a\nhello world\nc\n", false, &[sel(1, 6, 11)]);
        assert_eq!(idx, "a\nworld\nc\n");
    }

    #[test]
    fn git_stage_parte_de_linea_borrada() {
        let (idx, _) = probar("a\nhello world\nc\n", "a\nc\n", false, &[sel(1, 0, 6)]);
        assert_eq!(idx, "a\nworld\nc\n");
    }

    #[test]
    fn git_stage_varias_lineas_mezcla_entera_y_parcial() {
        let old = "a\nuno\ndos\ntres\nz\n";
        let new = "a\nUNO\nDOS dos\ntres 3\nz\n";
        // diff: -uno -dos -tres +UNO +DOS dos +tres 3
        let (idx, _) = probar(old, new, false, &[all(1), all(4), sel(5, 0, 3)]);
        // la «tres» sin seleccionar queda como contexto entre lo borrado y lo añadido (igual que el stage de líneas normal)
        assert_eq!(idx, "a\ntres\nUNO\nDOSdos\nz\n");
    }

    #[test]
    fn git_unstage_parte_de_linea_modificada() {
        let (idx, wt) = probar("a\nlet x = 1;\nc\n", "a\nlet x = 1 + 2 + 3;\nc\n", true, &[sel(2, 9, 13)]);
        assert_eq!(idx, "a\nlet x = 1 + 3;\nc\n");
        assert_eq!(wt, "a\nlet x = 1 + 2 + 3;\nc\n");
    }

    #[test]
    fn git_unstage_parte_de_linea_nueva_sin_pareja() {
        let (idx, _) = probar("a\nc\n", "a\nhello world\nc\n", true, &[sel(1, 0, 5)]);
        assert_eq!(idx, "a\n world\nc\n");
    }

    #[test]
    fn git_unstage_parte_de_linea_borrada() {
        let (idx, _) = probar("a\nhello world\nc\n", "a\nc\n", true, &[sel(1, 0, 5)]);
        assert_eq!(idx, "a\nhello\nc\n");
    }

    #[test]
    fn git_unstage_todo_deja_el_indice_como_head() {
        let (idx, _) = probar("a\nold\nc\n", "a\nnew\nc\n", true, &[all(1), all(2)]);
        assert_eq!(idx, "a\nold\nc\n");
    }

    #[test]
    fn seleccion_vacia_o_de_contexto_es_error() {
        assert!(build_selection_patch(&file(), 0, &[], false).is_err());
        assert!(build_selection_patch(&file(), 0, &[all(0), all(4)], false).is_err());
        assert!(build_selection_patch(&file(), 0, &[all(99)], false).is_err());
    }
}
