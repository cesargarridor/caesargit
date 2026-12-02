import { Avatar, DiffSkeleton, EmptyState } from "../layout/Visuals";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownAZ, Cherry, GitCompare, History, Pencil, Search, Undo2, X } from "lucide-react";
import { useRepoStore } from "../../store/useRepoStore";
import { useCenterDiff } from "../../store/useCenterDiff";
import type { CommitNode, DiffFile } from "../../types/git";
import DiffViewer from "./DiffViewer";
import FileFinder from "./FileFinder";
import { FileHistoryModal } from "./FileHistoryModal";
import { ContextMenu, useContextMenu, type MenuItem } from "./ContextMenu";
import { FileList, ViewToggle } from "./FileTree";
import { StatusIcon } from "./StatusIcon";
import { copyText, diffArgs, useDiffPrefs } from "./fileUtils";

import { tx } from "../../lib/i18n";
export { fmtDate } from "./fileUtils";
export { FileHistoryModal } from "./FileHistoryModal";

const STASH_RE = /^stash@\{(\d+)\}$/;

const pad = (n: number) => String(n).padStart(2, "0");
/** 26/11/2026 @ 15:52 (formato GitKraken) */
const gkDate = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} @ ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export default function CommitDetail() {
  const selection = useRepoStore((s) => s.selection);
  const run = useRepoStore((s) => s.run);
  const act = useRepoStore((s) => s.act);
  const ask = useRepoStore((s) => s.ask);
  const confirm = useRepoStore((s) => s.confirm);
  const setModal = useRepoStore((s) => s.setModal);
  const setSelection = useRepoStore((s) => s.setSelection);
  const repoId = useRepoStore((s) => s.activeId);
  const rows = useRepoStore((s) => s.tabs.find((t) => t.info.id === s.activeId)?.rows);
  const prefs = useDiffPrefs();
  const menu = useContextMenu<MenuItem[]>();
  const wipCount = useRepoStore((s) => s.tabs.find((t) => t.info.id === s.activeId)?.status?.files.length ?? 0);

  const rawSha = selection?.kind === "commit" ? selection.sha : selection?.kind === "file" ? selection.sha ?? null : null;
  // soporta selección de stash por nombre (stash@{n}): se resuelve al sha real del nodo del grafo
  const sha = useMemo(() => {
    if (!rawSha) return null;
    const m = STASH_RE.exec(rawSha);
    if (!m) return rawSha;
    return rows?.find((r) => r.commit.refs.some((x) => x.kind === "stash" && x.name === rawSha))?.commit.sha ?? rawSha;
  }, [rawSha, rows]);
  const stashIndex = useMemo(() => {
    if (!sha) return null;
    const m = rawSha ? STASH_RE.exec(rawSha) : null;
    if (m) return Number(m[1]);
    const ref = rows?.find((r) => r.commit.sha === sha)?.commit.refs.find((x) => x.kind === "stash");
    const mm = ref ? STASH_RE.exec(ref.name) : null;
    return mm ? Number(mm[1]) : null;
  }, [rawSha, sha, rows]);

  const [commit, setCommit] = useState<CommitNode | null>(null);
  const [files, setFiles] = useState<DiffFile[]>([]);
  const [file, setFile] = useState<string | null>(null);
  const [diff, setDiff] = useState<DiffFile | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [allFiles, setAllFiles] = useState(false);
  const [sortAz, setSortAz] = useState(false);

  useEffect(() => {
    setCommit(null); setFiles([]); setFile(null); setDiff(null); setAllFiles(false);
    if (!sha) return;
    let live = true;
    setLoading(true);
    Promise.all([
      run<CommitNode>("get_commit_detail", { sha }),
      run<DiffFile[]>("get_commit_files", { sha }),
    ])
      .then(([c, f]) => { if (live) { setCommit(c); setFiles(f); } })
      .catch(() => undefined)
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [sha, repoId, run]);

  const openDiff = useCenterDiff((s) => s.open);
  const closeDiff = useCenterDiff((s) => s.close);
  // el diff va al panel central; el visor local solo se usa en «View all files»
  useEffect(() => {
    if (sha && file && repoId && !allFiles) openDiff({ repoId, kind: "commit", sha, path: file });
  }, [sha, file, repoId, allFiles, openDiff]);
  useEffect(() => {
    if (!sha || !file || !allFiles) { setDiff(null); return; }
    let live = true;
    run<DiffFile>("get_commit_file_diff", { sha, path: file, ...diffArgs(prefs) })
      .then((d) => live && setDiff(d))
      .catch(() => live && setDiff(null));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sha, file, allFiles, prefs.ignoreWhitespace, prefs.context, prefs.wordDiff, run]);

  const openMenu = (e: React.MouseEvent, items: MenuItem[]) => menu.open(e, items);
  const compare = (a: string, b: string) => setModal({ kind: "compare", a, b });

  if (!sha) return <EmptyState art="select" title={tx("Selecciona un commit")} />;
  if (!commit) return (loading ? <DiffSkeleton /> : <EmptyState art="select" title={tx("Commit no disponible")} />);

  const parents = commit.parents;
  const isStash = stashIndex !== null;
  const stashRef = `stash@{${stashIndex}}`;

  const doRevert = async () => {
    const ok = await confirm({ title: tx("Revert"), message: tx("Se creará un commit que deshace {0}.", commit.shortSha), confirmLabel: tx("Revert") });
    if (ok) await act("revert_commit", { shas: [commit.sha] });
  };
  const stashEditMsg = async () => {
    const r = await ask({ title: tx("Editar mensaje del stash"), fields: [{ key: "message", label: tx("Mensaje"), initial: commit.subject }], confirmLabel: tx("Guardar") });
    if (r && r.message.trim()) await act("stash_rename", { index: stashIndex, message: r.message.trim() });
  };
  const stashDrop = async () => {
    const ok = await confirm({ title: tx("Borrar stash"), message: tx("{0} se eliminará.", stashRef), confirmLabel: tx("Borrar"), danger: true });
    if (ok) { await act("stash_drop", { index: stashIndex }); setSelection(null); }
  };

  const fileMenu = (f: DiffFile): MenuItem[] => [
    { label: tx("Open file at this commit"), onClick: () => { setFile(f.path); } },
    { label: tx("File history"), onClick: () => setHistory(f.path) },
    { label: tx("Blame"), onClick: () => setModal({ kind: "blame", path: f.path, rev: commit.sha }) },
    ...(isStash ? [{ label: tx("Apply this file from stash"), onClick: () => void act("stash_apply_file", { index: stashIndex, path: f.path }) }] : []),
    { sep: true },
    { label: tx("Copy file path"), onClick: () => copyText(f.path) },
  ];

  const renderFile = (f: DiffFile, ctx: { depth: number; tree: boolean }) => {
    const slash = f.path.lastIndexOf("/");
    const dir = ctx.tree || slash < 0 ? "" : f.path.slice(0, slash + 1);
    const base = f.path.slice(slash + 1);
    return (
      <div key={f.path} onClick={() => { if (file === f.path && !allFiles) { setFile(null); closeDiff(); } else setFile(f.path); }} onContextMenu={(e) => openMenu(e, fileMenu(f))}
        style={ctx.tree ? { paddingLeft: 12 + ctx.depth * 14 } : undefined}
        className={`group flex cursor-pointer items-center gap-2.5 py-[7px] pr-3 text-[15px] hover:bg-elev ${ctx.tree ? "" : "pl-3"} ${file === f.path ? "bg-amber/20 shadow-[inset_3px_0_0_rgb(var(--c-accent))]" : ""}`}>
        <StatusIcon status={f.status} />
        <span className="flex min-w-0 flex-1 items-baseline" title={f.path}>
          {dir && <span className="min-w-0 truncate text-gray-400">{dir}</span>}
          <span className="shrink-0 font-medium text-gray-50">{f.oldPath ? `${base} ← ${f.oldPath.slice(f.oldPath.lastIndexOf("/") + 1)}` : base}</span>
        </span>
        <button title={tx("Blame")} onClick={(e) => { e.stopPropagation(); setModal({ kind: "blame", path: f.path, rev: commit.sha }); }} className="hidden text-gray-400 hover:text-amber group-hover:block"><Search size={14} /></button>
        <button title={tx("File History")} onClick={(e) => { e.stopPropagation(); setHistory(f.path); }} className="hidden text-gray-400 hover:text-amber group-hover:block"><History size={14} /></button>
      </div>
    );
  };

  const shownFiles = sortAz ? [...files].sort((a, b) => a.path.localeCompare(b.path)) : files;
  const nOf = (re: RegExp) => files.filter((f) => re.test(f.status.charAt(0))).length;
  const summary = ([[nOf(/[MT]/), "modified"], [nOf(/[A?]/), "added"], [nOf(/D/), "deleted"], [nOf(/[RC]/), "renamed"]] as [number, string][])
    .filter(([n]) => n > 0).map(([n, l]) => `${n} ${l}`).join(" · ") || `${files.length} files`;
  const fileView = prefs.fileView;
  const btn = "flex items-center gap-1.5 rounded border border-line px-2.5 py-1 text-[13px] text-gray-200 hover:border-amber hover:text-amber";
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel text-gray-200">
      {wipCount > 0 && (
        <div className="flex shrink-0 items-center justify-center gap-3 bg-amber/25 px-3 py-2 text-sm font-medium text-gray-50">
          <span>{wipCount} {tx("file change")}{wipCount === 1 ? "" : "s"} {tx("in working directory")}</span>
          <button onClick={() => setSelection({ kind: "wip" })} className="rounded border border-gray-100/70 px-2.5 py-0.5 text-xs font-semibold hover:bg-gray-100/15">{tx("View Changes")}</button>
        </div>
      )}
      <div className="shrink-0 border-b border-line px-3 py-2 text-center text-[15px]">
        <span className="text-gray-400">{isStash ? stashRef : tx("commit")}: </span>
        <button title={tx("Copiar SHA")} onClick={() => copyText(commit.sha)} className="font-medium text-gray-50 hover:text-amber">{commit.shortSha}</button>
      </div>

      <div className="shrink-0 px-3 pt-3">
        <div className="max-h-[230px] min-h-[110px] overflow-auto rounded-md border border-line/70 bg-app px-4 py-3 text-[19px] leading-snug text-gray-50">
          {commit.subject}
          {commit.body.trim() && <pre className="mt-3 whitespace-pre-wrap font-sans text-[14px] leading-relaxed text-gray-300">{commit.body.trim()}</pre>}
        </div>
        <div className="mx-auto mt-2 h-[5px] w-24 rounded-full bg-line" />
      </div>

      <div className="flex shrink-0 items-center gap-3 px-3 py-3">
        <Avatar name={commit.authorName} email={commit.authorEmail} size={48} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[17px] text-gray-50" title={`${commit.authorName} <${commit.authorEmail}>`}>{commit.authorName}</div>
          <div className="text-[14px] text-gray-300">{tx("authored")} {gkDate(commit.authorDate)}</div>
        </div>
        <div className="shrink-0 text-right text-[14px] text-gray-300">
          {parents.length > 0 && (
            <>
              {tx("parent:")}{" "}
              {parents.map((p, i) => (
                <span key={p}>{i > 0 && ","}<button onClick={() => setSelection({ kind: "commit", sha: p })} className="text-gray-50 hover:text-amber hover:underline">{p.slice(0, 6)}</button></span>
              ))}
            </>
          )}
        </div>
      </div>

      {commit.refs.length > 0 && (
        <div className="flex shrink-0 flex-wrap gap-1.5 px-3 pb-2">
          {commit.refs.map((r) => (
            <span key={r.kind + r.name} className="rounded border border-line bg-elev px-2 py-0.5 text-[13px] text-gray-200">{r.name}</span>
          ))}
        </div>
      )}

      <div className="flex shrink-0 flex-wrap gap-1.5 px-3 pb-2">
        {isStash ? (
          <>
            <button className={btn} onClick={() => void act("stash_apply", { index: stashIndex })}>{tx("Apply")}</button>
            <button className={btn} onClick={() => void act("stash_pop", { index: stashIndex })}>{tx("Pop")}</button>
            <button className={btn} onClick={() => void stashEditMsg()}>{tx("Edit message")}</button>
            <button className={`${btn} hover:!border-git-deleted hover:!text-git-deleted`} onClick={() => void stashDrop()}><X size={13} /> {tx("Drop")}</button>
          </>
        ) : (
          <>
            <button className={btn} onClick={(e) => openMenu(e, [
              ...(parents[0] ? [{ label: tx("Con su padre ({0})", parents[0].slice(0, 7)), onClick: () => compare(parents[0], commit.sha) }] : []),
              { label: tx("Con HEAD"), onClick: () => compare(commit.sha, "HEAD") },
            ])}><GitCompare size={13} /> {tx("Compare")}</button>
            <button className={btn} onClick={() => void act("cherry_pick", { shas: [commit.sha] })}><Cherry size={13} /> {tx("Cherry-pick")}</button>
            <button className={btn} onClick={() => void doRevert()}><Undo2 size={13} /> {tx("Revert")}</button>
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 px-3 py-2 text-[15px] text-gray-100">
        <Pencil size={14} className="text-git-modified" /> {summary}
      </div>
      <div className="flex shrink-0 items-center gap-3 px-3 pb-2">
        <button title={sortAz ? tx("Orden original") : tx("Ordenar A → Z")} onClick={() => setSortAz((v) => !v)}
          className={`rounded p-1 hover:bg-elev ${sortAz ? "text-amber" : "text-gray-300"}`}><ArrowDownAZ size={20} /></button>
        <div className="mx-auto flex overflow-hidden rounded-md border border-line bg-app text-[14px]">
          {([["path", "Path"], ["tree", "Tree"]] as const).map(([v, l]) => (
            <button key={v} onClick={() => prefs.set({ fileView: v })}
              className={`px-4 py-1.5 ${fileView === v ? "bg-elev font-medium text-gray-50" : "text-gray-300 hover:text-gray-50"}`}>{l}</button>
          ))}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-[14px] text-gray-200">
          <input type="checkbox" className="h-4 w-4 accent-amber" checked={allFiles} onChange={(e) => setAllFiles(e.target.checked)} />
          {tx("View all files")}
        </label>
      </div>

      <div className="min-h-[80px] flex-1 overflow-y-auto border-t border-line/60 pt-1">
        <FileList items={shownFiles} view={prefs.fileView} renderFile={renderFile} id="c" />
      </div>

      {allFiles && (
        <div className="fixed inset-4 z-50 flex flex-col rounded-lg border border-line bg-app shadow-2xl animate-pop-in">
          <div className="flex items-center gap-2 border-b border-line bg-panel px-3 py-2 text-sm">
            <span className="font-semibold text-amber">{commit.shortSha}</span>
            <span className="min-w-0 flex-1 truncate">{commit.subject}</span>
            <span className="text-xs text-gray-500">{files.length} {tx("files")}</span>
            <button onClick={() => setAllFiles(false)} className="text-gray-400 hover:text-amber"><X size={15} /></button>
          </div>
          <div className="flex min-h-0 flex-1">
            <div className="w-72 shrink-0 overflow-y-auto border-r border-line bg-panel">
              <div className="flex justify-end border-b border-line px-2 py-1"><ViewToggle /></div>
              <FileList items={files} view={prefs.fileView} renderFile={renderFile} id="all" />
            </div>
            <div className="min-w-0 flex-1">
              {diff ? <DiffViewer diff={diff} context="commit" rev={commit.sha} onClose={() => setAllFiles(false)} /> : <EmptyState art="diff" title={tx("Elige un archivo")} />}
            </div>
          </div>
        </div>
      )}

      {menu.menu && <ContextMenu x={menu.menu.x} y={menu.menu.y} items={menu.menu.data} onClose={menu.close} />}
      {history && <FileHistoryModal path={history} onClose={() => setHistory(null)} />}
      <FileFinder suggestions={files.map((f) => f.path)} />
    </div>
  );
}
