import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, GitMerge, Minus, MoreHorizontal, Plus, RotateCcw } from "lucide-react";
import { useRepoStore } from "../../store/useRepoStore";
import { useCenterDiff } from "../../store/useCenterDiff";
import type { FileChange } from "../../types/git";
import CommitBox from "./CommitBox";
import FileFinder from "./FileFinder";
import { FileHistoryModal } from "./FileHistoryModal";
import { ContextMenu, useContextMenu, type MenuItem } from "./ContextMenu";
import { FileList, ViewToggle, orderedFiles } from "./FileTree";
import { baseName, copyText, extOf, inEditable, useDiffPrefs } from "./fileUtils";
import { StatusIcon } from "./StatusIcon";

import { tx } from "../../lib/i18n";
import { useToolPrefs } from "../../store/useToolPrefs";
export { statusColor } from "./fileUtils";

const OP_LABEL: Record<string, string> = {
  merge: "Merge", rebase: "Rebase", "cherry-pick": "Cherry-pick", revert: "Revert",
};

/** Banner de operación en curso (merge/rebase/cherry-pick/revert) con Continue / Abort / Skip. */
export function OperationBanner() {
  const op = useRepoStore((s) => s.tabs.find((t) => t.info.id === s.activeId)?.status?.operation ?? null);
  const conflicts = useRepoStore(
    (s) => s.tabs.find((t) => t.info.id === s.activeId)?.status?.files.filter((f) => f.conflicted).length ?? 0,
  );
  const act = useRepoStore((s) => s.act);
  const confirm = useRepoStore((s) => s.confirm);
  const [busy, setBusy] = useState(false);
  if (!op) return null;
  const label = OP_LABEL[op] ?? op;
  const go = async (cmd: "op_abort" | "op_continue" | "op_skip") => {
    if (cmd === "op_abort") {
      const ok = await confirm({
        title: tx("Abortar {0}", label),
        message: tx("Se cancelará el {0} en curso y se descartará su progreso.", label.toLowerCase()),
        confirmLabel: tx("Abortar"),
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    await act(cmd);
    setBusy(false);
  };
  const b = "rounded border border-line px-2 py-0.5 text-gray-300 disabled:opacity-50";
  return (
    <div className="flex items-center gap-2 border-b border-amber/40 bg-amber/10 px-3 py-2 text-xs">
      <GitMerge size={14} className="shrink-0 text-amber" />
      <span className="flex-1 text-amber">
        {label} {tx("en curso")}{conflicts > 0 ? tx(" · {0} conflicto{1}", conflicts, conflicts === 1 ? "" : "s") : ""}
      </span>
      <button disabled={busy} onClick={() => go("op_abort")} className={`${b} hover:border-git-deleted hover:text-git-deleted`}>{tx("Abort")}</button>
      {op !== "merge" && (
        <button disabled={busy} onClick={() => go("op_skip")} title={tx("Omite este paso (--skip)")} className={`${b} hover:border-amber hover:text-amber`}>{tx("Skip")}</button>
      )}
      <button disabled={busy || conflicts > 0} onClick={() => go("op_continue")} title={conflicts > 0 ? tx("Resuelve los conflictos primero") : ""} className="rounded bg-amber px-2 py-0.5 font-medium text-onacc hover:bg-amber-hover disabled:opacity-40">
        {tx("Continue")}
      </button>
    </div>
  );
}

const keyOf = (staged: boolean, path: string) => (staged ? "s:" : "u:") + path;
const isUntracked = (f: FileChange) => f.worktree === "?" || f.index === "?";

interface RowProps {
  f: FileChange;
  staged: boolean;
  selected: boolean;
  active: boolean;
  depth: number;
  tree: boolean;
  onClick: (e: React.MouseEvent) => void;
  onToggle: () => void;
  onDiscard?: () => void;
  onMenu: (e: React.MouseEvent) => void;
}

function FileRow({ f, staged, selected, active, depth, tree, onClick, onToggle, onDiscard, onMenu }: RowProps) {
  const ch = staged ? f.index : f.worktree;
  const { dir, name } = baseName(f.path);
  return (
    <div
      onClick={onClick}
      onContextMenu={onMenu}
      style={tree ? { paddingLeft: 12 + depth * 14 } : undefined}
      className={`group relative flex cursor-pointer select-none items-center gap-2.5 overflow-hidden py-[7px] pr-2 text-[15px] hover:bg-elev ${tree ? "" : "pl-3"} ${selected || active ? "bg-amber/20" : ""} ${active ? "shadow-[inset_3px_0_0_rgb(var(--c-accent))]" : ""}`}
    >
      <StatusIcon status={ch === " " ? "M" : ch} />
      {/* La carpeta se recorta con «…» y el nombre del archivo nunca se corta. Los botones salen encima, al final, solo al pasar el ratón. */}
      <span className="flex min-w-0 flex-1 items-baseline overflow-hidden" title={f.path}>
        {!tree && dir && <span className="min-w-0 truncate text-gray-400">{dir}</span>}
        <span className="shrink-0 whitespace-nowrap font-medium text-gray-50">{name}</span>
      </span>
      <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-1 bg-gradient-to-l from-elev from-85% to-transparent py-0 pl-8 pr-2 opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
      {onDiscard && (
        <button title={tx("Descartar cambios")} onClick={(e) => { e.stopPropagation(); onDiscard(); }} className="shrink-0 rounded p-1 text-gray-400 hover:bg-line hover:text-git-deleted">
          <RotateCcw size={15} />
        </button>
      )}
      <button title={tx("Más")} onClick={onMenu} className="shrink-0 rounded p-1 text-gray-400 hover:bg-line hover:text-amber">
        <MoreHorizontal size={15} />
      </button>
      <button
        onClick={(e) => { e.stopPropagation(); onToggle(); }}
        title={staged ? tx("Quitar del stage (U)") : tx("Añadir al stage (S)")}
        className={`shrink-0 whitespace-nowrap rounded border px-2.5 py-0.5 text-[13px] font-semibold ${staged
          ? "border-git-modified/70 bg-git-modified/20 text-git-modified hover:bg-git-modified hover:text-onacc"
          : "border-git-added/70 bg-git-added/20 text-git-added hover:bg-git-added hover:text-white"}`}>
        {staged ? tx("Unstage File") : tx("Stage File")}
      </button>
      </span>
    </div>
  );
}

function SectionHeader(props: { title: string; count: number; children?: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-y border-line bg-panel px-3 py-2 text-[15px] font-semibold tracking-wide text-gray-100">
      <span className="shrink-0 whitespace-nowrap">{props.title} ({props.count})</span>
      <span className="ml-auto flex flex-wrap items-center justify-end gap-1.5 [&_button]:whitespace-nowrap">{props.children}</span>
    </div>
  );
}

const EDITORS = ["code", "cursor", "windsurf", "zed", "subl", "idea", "webstorm", "pycharm"];
const EDITOR_LABEL: Record<string, string> = {
  code: "VS Code", cursor: "Cursor", windsurf: "Windsurf", zed: "Zed", subl: "Sublime Text", idea: "IntelliJ IDEA", webstorm: "WebStorm", pycharm: "PyCharm",
};

type MenuTarget = { f: FileChange; staged: boolean };

export default function WipPanel() {
  const tab = useRepoStore((s) => s.tabs.find((t) => t.info.id === s.activeId) ?? null);
  const act = useRepoStore((s) => s.act);
  const ask = useRepoStore((s) => s.ask);
  const confirm = useRepoStore((s) => s.confirm);
  const setModal = useRepoStore((s) => s.setModal);
  const prefs = useDiffPrefs();
  const fileView = prefs.fileView;
  const ctxMenu = useContextMenu<MenuTarget>();

  // Orden alfabético por ruta: git lista primero lo versionado y al final lo nuevo, y un archivo saltaba de sitio al pasar de
  // una lista a otra. Con un orden fijo cae directamente donde se va a quedar.
  const files = useMemo(
    () => [...(tab?.status?.files ?? [])].sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: "base", numeric: true })),
    [tab?.status?.files],
  );
  const repoPath = tab?.info.path ?? "";
  const conflicted = useMemo(() => files.filter((f) => f.conflicted), [files]);
  const unstaged = useMemo(() => files.filter((f) => f.unstaged && !f.conflicted), [files]);
  const staged = useMemo(() => files.filter((f) => f.staged && !f.conflicted), [files]);
  const uOrder = useMemo(() => orderedFiles(unstaged, fileView), [unstaged, fileView]);
  const sOrder = useMemo(() => orderedFiles(staged, fileView), [staged, fileView]);

  const [multi, setMulti] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  // el diff se muestra en el centro; aquí solo guardamos qué archivo está activo
  const target = useCenterDiff((s) => s.target);
  const openDiff = useCenterDiff((s) => s.open);
  const closeDiff = useCenterDiff((s) => s.close);
  const repoId = tab?.info.id ?? "";
  const sel = target && target.kind === "wip" && target.repoId === repoId ? { path: target.path, staged: target.staged } : null;
  const setSel = (v: { path: string; staged: boolean } | null) => {
    if (v) openDiff({ repoId, kind: "wip", path: v.path, staged: v.staged });
    else closeDiff();
  };

  // limpiar selección múltiple de archivos que ya no existen en su lista
  useEffect(() => {
    setMulti((m) => {
      const next = new Set([...m].filter((k) => (k.startsWith("s:") ? staged : unstaged).some((f) => f.path === k.slice(2))));
      return next.size === m.size ? m : next;
    });
  }, [staged, unstaged]);

  /* ---------- acciones ---------- */
  const doStage = (paths: string[]) => act("stage_paths", { paths });
  const doUnstage = (paths: string[]) => act("unstage_paths", { paths });
  const doDiscard = async (fs: FileChange[]) => {
    if (fs.length === 0) return;
    const ok = await confirm({
      title: tx("Descartar cambios"),
      message: fs.length === 1 ? tx("Se perderán los cambios de {0}. No se puede deshacer.", fs[0].path) : tx("Se perderán los cambios de {0} archivos. No se puede deshacer.", fs.length),
      confirmLabel: fs.length === 1 ? tx("Descartar") : tx("Descartar {0} archivos", fs.length),
      danger: true,
    });
    if (!ok) return;
    const tracked = fs.filter((f) => !isUntracked(f)).map((f) => f.path);
    const untracked = fs.filter(isUntracked).map((f) => f.path);
    if (tracked.length) await act("discard_paths", { paths: tracked });
    if (untracked.length) await act("clean_untracked", { paths: untracked });
  };
  const discardAll = async () => {
    const ok = await confirm({
      title: tx("Descartar todo"),
      message: tx("Se perderán todos los cambios sin commitear ({0} archivos). No se puede deshacer.", unstaged.length),
      confirmLabel: tx("Descartar todo"),
      danger: true,
    });
    if (ok) await act("discard_all");
  };
  const cleanUntracked = async () => {
    const n = unstaged.filter(isUntracked).length;
    const ok = await confirm({
      title: tx("Limpiar archivos sin seguimiento"),
      message: tx("Se borrarán del disco {0} archivo{1} sin seguimiento (no ignorados). Se puede deshacer con Undo.", n, n === 1 ? "" : "s"),
      confirmLabel: tx("Borrar"),
      danger: true,
    });
    if (ok) await act("clean_untracked", {});
  };
  const stashFiles = async (paths: string[]) => {
    const r = await ask({
      title: paths.length === 1 ? tx("Stash file") : tx("Stash {0} files", paths.length),
      fields: [{ key: "message", label: tx("Mensaje (opcional)"), optional: true }],
      confirmLabel: tx("Stash"),
    });
    if (r) await act("stash_push", { message: r.message?.trim() || undefined, untracked: true, paths });
  };

  /* ---------- selección (Shift/Ctrl) ---------- */
  const onRowClick = (f: FileChange, isStaged: boolean, e: React.MouseEvent) => {
    const k = keyOf(isStaged, f.path);
    if (e.shiftKey && anchor.current && anchor.current.startsWith(isStaged ? "s:" : "u:")) {
      const order = (isStaged ? sOrder : uOrder).map((x) => x.path);
      const a = order.indexOf(anchor.current.slice(2));
      const b = order.indexOf(f.path);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        setMulti(new Set(order.slice(lo, hi + 1).map((p) => keyOf(isStaged, p))));
        setSel({ path: f.path, staged: isStaged });
        return;
      }
    }
    if (e.metaKey || e.ctrlKey) {
      setMulti((m) => { const n = new Set(m); if (n.has(k)) n.delete(k); else n.add(k); return n; });
      anchor.current = k;
      setSel({ path: f.path, staged: isStaged });
      return;
    }
    if (sel && sel.path === f.path && sel.staged === isStaged && multi.size <= 1) {
      closeDiff();
      setMulti(new Set());
      return;
    }
    anchor.current = k;
    setMulti(new Set([k]));
    setSel({ path: f.path, staged: isStaged });
  };

  const selected = useMemo(() => {
    const keys = multi.size > 0 ? multi : sel ? new Set([keyOf(sel.staged, sel.path)]) : new Set<string>();
    return {
      u: unstaged.filter((f) => keys.has(keyOf(false, f.path))),
      s: staged.filter((f) => keys.has(keyOf(true, f.path))),
    };
  }, [multi, sel, unstaged, staged]);
  const selCount = selected.u.length + selected.s.length;

  // atajos S / U sobre el/los archivos seleccionados (fuera de inputs)
  const kb = useRef({ selected, doStage, doUnstage });
  kb.current = { selected, doStage, doUnstage };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || inEditable(e.target)) return;
      const k = e.key.toLowerCase();
      if (k !== "s" && k !== "u") return;
      const { selected: s } = kb.current;
      if (k === "s" && s.u.length) { e.preventDefault(); void kb.current.doStage(s.u.map((f) => f.path)); }
      else if (k === "u" && s.s.length) { e.preventDefault(); void kb.current.doUnstage(s.s.map((f) => f.path)); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  /* ---------- menú contextual ---------- */
  const ignoreItems = (path: string): MenuItem[] => {
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : null;
    const ext = extOf(path);
    const pair = (kind: "file" | "folder" | "extension"): MenuItem[] => [
      { label: ".gitignore", onClick: () => void act("ignore_pattern", { path, kind, target: "gitignore" }) },
      { label: tx("Solo local (.git/info/exclude)"), onClick: () => void act("ignore_pattern", { path, kind, target: "local" }) },
    ];
    const items: MenuItem[] = [{ label: tx("This file"), children: pair("file") }];
    if (dir) items.push({ label: tx("This folder ({0}/)", dir), children: pair("folder") });
    if (ext) items.push({ label: tx("This extension (*.{0})", ext), children: pair("extension") });
    return items;
  };

  const menuItems = ({ f, staged: isStaged }: MenuTarget): MenuItem[] => {
    const inSel = multi.has(keyOf(isStaged, f.path));
    if (!f.conflicted && multi.size > 1 && inSel) {
      const us = selected.u;
      const ss = selected.s;
      const all = [...us, ...ss];
      const items: MenuItem[] = [];
      if (us.length) items.push({ label: tx("Stage {0} files", us.length), onClick: () => void doStage(us.map((x) => x.path)) });
      if (ss.length) items.push({ label: tx("Unstage {0} files", ss.length), onClick: () => void doUnstage(ss.map((x) => x.path)) });
      if (us.length) items.push({ label: tx("Discard {0} files", us.length), danger: true, onClick: () => void doDiscard(us) });
      items.push({ label: tx("Stash {0} files", all.length), onClick: () => void stashFiles(all.map((x) => x.path)) });
      items.push({ sep: true }, { label: tx("Copy paths"), onClick: () => copyText(all.map((x) => x.path).join("\n")) });
      return items;
    }
    const p = f.path;
    const items: MenuItem[] = [];
    if (f.conflicted) {
      items.push(
        { label: tx("Resolve…"), onClick: () => setModal({ kind: "conflict", path: p }) },
        { label: tx("Resolve using Ours (Current)"), onClick: () => void act("resolve_with_side", { path: p, side: "ours" }) },
        { label: tx("Resolve using Theirs (Incoming)"), onClick: () => void act("resolve_with_side", { path: p, side: "theirs" }) },
        { sep: true },
      );
    } else {
      items.push(
        isStaged
          ? { label: tx("Unstage file"), hint: "U", onClick: () => void doUnstage([p]) }
          : { label: tx("Stage file"), hint: "S", onClick: () => void doStage([p]) },
      );
      if (!isStaged) items.push({ label: isUntracked(f) ? tx("Delete file (clean)") : tx("Discard changes"), danger: true, onClick: () => void doDiscard([f]) });
      items.push({ label: tx("Stash file"), onClick: () => void stashFiles([p]) });
      items.push({ label: tx("Ignore"), children: ignoreItems(p) }, { sep: true });
    }
    items.push(
      { label: tx("File history"), onClick: () => setHistory(p) },
      { label: tx("Blame"), onClick: () => setModal({ kind: "blame", path: p }) },
      { sep: true },
      { label: tx("Open in default program"), onClick: () => void act("open_in_editor", { path: p }) },
      { label: tx("Open in external diff tool"), disabled: isUntracked(f), onClick: () => void act("run_difftool", { path: p, staged: isStaged }) },
      ...(useToolPrefs.getState().editor ? [{ label: tx("Abrir en {0}", useToolPrefs.getState().editor), onClick: () => void act("open_in_editor", { path: p, editor: useToolPrefs.getState().editor }) }] : []),
      { label: tx("Open in editor"), children: EDITORS.map((ed) => ({ label: EDITOR_LABEL[ed], onClick: () => void act("open_in_editor", { path: p, editor: ed }) })) },
      { label: tx("Show in folder"), onClick: () => void act("reveal_in_file_manager", { path: p }) },
      { sep: true },
      { label: tx("Copy file path"), onClick: () => copyText(p) },
      { label: tx("Copy full path"), onClick: () => copyText(`${repoPath.replace(/[\\/]$/, "")}/${p}`) },
    );
    return items;
  };

  if (!tab) return <div className="p-4 text-sm text-gray-500">{tx("Sin repositorio activo.")}</div>;

  const renderRow = (f: FileChange, isStaged: boolean, ctx: { depth: number; tree: boolean }) => (
    <FileRow
      key={keyOf(isStaged, f.path)}
      f={f} staged={isStaged} depth={ctx.depth} tree={ctx.tree}
      selected={multi.has(keyOf(isStaged, f.path))}
      active={sel?.path === f.path && sel.staged === isStaged}
      onClick={(e) => onRowClick(f, isStaged, e)}
      onToggle={() => (isStaged ? doUnstage([f.path]) : doStage([f.path]))}
      onDiscard={isStaged ? undefined : () => void doDiscard([f])}
      onMenu={(e) => ctxMenu.open(e, { f, staged: isStaged })}
    />
  );

  const untrackedCount = unstaged.filter(isUntracked).length;
  const hasBulk = multi.size > 1;
  const miniBtn = "rounded border border-line px-1.5 py-0.5 text-[12px] font-normal text-gray-300 hover:border-amber hover:text-amber";

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel text-gray-200">
      <OperationBanner />
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-2 py-1">
          <span className="text-[13px] text-gray-500">{files.length} {tx("cambio")}{files.length === 1 ? "" : "s"}</span>
          <span className="flex-1" />
          <ViewToggle />
        </div>
        {hasBulk && (
          <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line bg-amber/10 px-2 py-1 text-[13px]">
            <span className="mr-1 text-amber">{selCount} {tx("seleccionados")}</span>
            {selected.u.length > 0 && <button className={miniBtn} onClick={() => void doStage(selected.u.map((f) => f.path))}>{tx("Stage")} {selected.u.length}</button>}
            {selected.s.length > 0 && <button className={miniBtn} onClick={() => void doUnstage(selected.s.map((f) => f.path))}>{tx("Unstage")} {selected.s.length}</button>}
            {selected.u.length > 0 && <button className={`${miniBtn} hover:!border-git-deleted hover:!text-git-deleted`} onClick={() => void doDiscard(selected.u)}>{tx("Discard")} {selected.u.length}</button>}
            <button className={miniBtn} onClick={() => void stashFiles([...selected.u, ...selected.s].map((f) => f.path))}>{tx("Stash")} {selCount}</button>
            <button className={miniBtn} onClick={() => setMulti(new Set())}>{tx("Limpiar")}</button>
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {files.length === 0 && <div className="p-4 text-center text-xs text-gray-500">{tx("Working tree limpio")}</div>}

          {conflicted.length > 0 && (
            <>
              <SectionHeader title={tx("Conflicts")} count={conflicted.length} />
              {conflicted.map((f) => (
                <div key={f.path} onClick={() => setModal({ kind: "conflict", path: f.path })} onContextMenu={(e) => ctxMenu.open(e, { f, staged: false })}
                  className="flex cursor-pointer items-center gap-2 px-2 py-[3px] text-xs hover:bg-elev">
                  <span className="flex h-3 w-3 shrink-0 animate-pulse items-center justify-center rounded-full bg-git-conflict" />
                  <AlertTriangle size={12} className="shrink-0 text-git-conflict" />
                  <span className="min-w-0 flex-1 truncate text-gray-200" title={f.path}>{f.path}</span>
                  <span className="text-[12px] text-git-conflict">{f.index}{f.worktree} {tx("Resolver")}</span>
                </div>
              ))}
            </>
          )}

          <div className="flex min-h-[104px] shrink flex-col">
          <SectionHeader title={tx("Unstaged Files")} count={unstaged.length}>
            {untrackedCount > 0 && <button onClick={() => void cleanUntracked()} title={tx("git clean: borra los archivos sin seguimiento")} className={`${miniBtn} hover:!border-git-deleted hover:!text-git-deleted`}>{tx("Clean")}</button>}
            {unstaged.length > 0 && (
              <>
                <button onClick={() => void discardAll()} className={`${miniBtn} hover:!border-git-deleted hover:!text-git-deleted`}>{tx("Discard all")}</button>
                <button onClick={() => void doStage(unstaged.map((f) => f.path))} className="rounded border border-git-added/70 bg-git-added/25 px-3 py-1 text-[13px] font-semibold text-git-added hover:bg-git-added hover:text-white">{tx("Stage All Changes")}</button>
              </>
            )}
          </SectionHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
          <FileList items={unstaged} view={fileView} id="u" renderFile={(f, c) => renderRow(f, false, c)}
            renderDirActions={(_d, fs) => (
              <button title={tx("Stage carpeta")} onClick={(e) => { e.stopPropagation(); void doStage(fs.map((f) => f.path)); }} className="rounded p-0.5 hover:text-amber"><Plus size={12} /></button>
            )} />
          </div>
          </div>

          <div className="flex min-h-[104px] shrink flex-col">
          <SectionHeader title={tx("Staged Files")} count={staged.length}>
            {staged.length > 0 && (
              <button onClick={() => void act("unstage_all")} className={miniBtn}>{tx("Unstage all")}</button>
            )}
          </SectionHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
          <FileList items={staged} view={fileView} id="s" renderFile={(f, c) => renderRow(f, true, c)}
            renderDirActions={(_d, fs) => (
              <button title={tx("Unstage carpeta")} onClick={(e) => { e.stopPropagation(); void doUnstage(fs.map((f) => f.path)); }} className="rounded p-0.5 hover:text-amber"><Minus size={12} /></button>
            )} />
          </div>
          </div>
        </div>

      </div>

      <CommitBox staged={staged} unstaged={unstaged} conflictCount={conflicted.length} />

      {ctxMenu.menu && <ContextMenu x={ctxMenu.menu.x} y={ctxMenu.menu.y} items={menuItems(ctxMenu.menu.data)} onClose={ctxMenu.close} />}
      {history && <FileHistoryModal path={history} onClose={() => setHistory(null)} />}
      <FileFinder suggestions={files.map((f) => f.path)} />
    </div>
  );
}
