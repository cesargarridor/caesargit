import { useCallback, useEffect, useState } from "react";
import { Pencil, X } from "lucide-react";
import { useRepoStore } from "../../store/useRepoStore";
import { useCenterDiff } from "../../store/useCenterDiff";
import type { DiffFile } from "../../types/git";
import DiffViewer, { type TextSel } from "./DiffViewer";
import { DiffSkeleton } from "../layout/Visuals";
import { baseName, diffArgs, useDiffPrefs } from "./fileUtils";

import { tx } from "../../lib/i18n";
/**
 * Diff a pantalla completa en el panel central (segunda/tercera captura de GitKraken).
 * Se recarga solo cuando cambia el estado del repo (el watcher dispara `refresh`), así que
 * refleja los cambios al instante; si el archivo se stagea/unstagea, sigue al archivo.
 */
export default function CenterDiff() {
  const target = useCenterDiff((s) => s.target);
  const close = useCenterDiff((s) => s.close);
  const open = useCenterDiff((s) => s.open);
  const run = useRepoStore((s) => s.run);
  const act = useRepoStore((s) => s.act);
  const confirm = useRepoStore((s) => s.confirm);
  const tab = useRepoStore((s) => s.tabs.find((t) => t.info.id === s.activeId) ?? null);
  const setModal = useRepoStore((s) => s.setModal);
  const prefs = useDiffPrefs();
  const [diff, setDiff] = useState<DiffFile | null>(null);
  const [loading, setLoading] = useState(true);

  const status = tab?.status;
  const t = target;
  const wipFile = t?.kind === "wip" ? status?.files.find((f) => f.path === t.path) : undefined;
  // estado actual del archivo: ¿sigue sin stagear / stageado?
  const wipSide: "unstaged" | "staged" | null =
    t?.kind !== "wip" ? null : !wipFile ? null : t.staged ? (wipFile.staged ? "staged" : wipFile.unstaged ? "unstaged" : null) : (wipFile.unstaged ? "unstaged" : wipFile.staged ? "staged" : null);

  // el archivo ya no tiene cambios -> cerrar; cambió de lado -> seguirlo
  useEffect(() => {
    if (!t || t.kind !== "wip" || !status) return;
    if (!wipSide) { close(); return; }
    if ((wipSide === "staged") !== t.staged) open({ ...t, staged: wipSide === "staged" });
  }, [t, status, wipSide, close, open]);

  useEffect(() => {
    if (!t) return;
    let live = true;
    // Un fallo puntual (git ocupado durante un refresco) no debe vaciar el diff que ya se ve: se conserva y se reintenta una vez.
    let retry: number | undefined;
    const load = (again: boolean) => {
      const r = t.kind === "wip"
        ? run<DiffFile>("get_file_diff", { path: t.path, staged: t.staged, ...diffArgs(prefs) })
        : run<DiffFile>("get_commit_file_diff", { sha: t.sha, path: t.path, ...diffArgs(prefs) });
      r.then((d) => { if (live) { setDiff(d); setLoading(false); } })
        .catch(() => {
          if (!live) return;
          if (again) { retry = window.setTimeout(() => load(false), 400); return; }
          setDiff((prev) => (prev && prev.path === t.path ? prev : null));
          setLoading(false);
        });
    };
    load(true);
    return () => { live = false; window.clearTimeout(retry); };
    // `status` cambia tras cada refresh del watcher: recarga en vivo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.kind, t?.path, t && "staged" in t ? t.staged : null, t && "sha" in t ? t.sha : null, prefs.ignoreWhitespace, prefs.context, prefs.wordDiff, status, run]);

  useEffect(() => { setLoading(true); }, [t?.path, t && "sha" in t ? t.sha : null]);

  const onHunk = useCallback(async (hunkIndex: number, action: "stage" | "unstage" | "discard") => {
    if (!t || t.kind !== "wip") return;
    if (action === "discard") {
      const ok = await confirm({ title: tx("Descartar hunk"), message: tx("Se perderán los cambios de este bloque."), confirmLabel: tx("Descartar"), danger: true });
      if (!ok) return;
    }
    await act("apply_hunk", { path: t.path, staged: t.staged, hunkIndex, action, ignoreWhitespace: prefs.ignoreWhitespace });
  }, [t, act, confirm, prefs.ignoreWhitespace]);
  const onLines = useCallback(async (hunkIndex: number, lineIndices: number[], action: "stage" | "unstage") => {
    if (!t || t.kind !== "wip") return;
    await act("apply_lines", { path: t.path, hunkIndex, lineIndices, action });
  }, [t, act]);

  const onSelection = useCallback(async (hunkIndex: number, selections: TextSel[], action: "stage" | "unstage") => {
    if (!t || t.kind !== "wip") return;
    await act("apply_selection", { path: t.path, hunkIndex, selections, action });
  }, [t, act]);

  if (!t) return null;
  const { dir, name } = baseName(t.path);
  const isWip = t.kind === "wip";
  return (
    <div className="absolute inset-0 z-20 flex min-h-0 flex-col bg-app animate-fade-in">
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-panel px-3 py-2 text-sm">
        <Pencil size={13} className="shrink-0 text-git-modified" />
        <span className="min-w-0 truncate" title={t.path}>
          <span className="text-gray-500">{dir}</span><span className="font-semibold text-gray-100">{name}</span>
        </span>
        <span className="flex-1" />
        <span className="font-mono text-[12px] text-gray-500">{tx("UTF-8")}</span>
        {isWip && (
          <button
            onClick={() => void act(t.staged ? "unstage_paths" : "stage_paths", { paths: [t.path] })}
            className={`rounded px-3 py-1 text-xs font-semibold text-white hover:opacity-90 ${t.staged ? "bg-git-modified" : "bg-git-added"}`}>
            {t.staged ? tx("Unstage File") : tx("Stage File")}
          </button>
        )}
        {isWip && (
          <button title={tx("Blame")} onClick={() => setModal({ kind: "blame", path: t.path })} className="rounded px-2 py-1 text-xs text-gray-400 hover:bg-elev hover:text-amber">{tx("Blame")}</button>
        )}
        <button title={tx("Cerrar (Esc)")} onClick={close} className="rounded p-1 text-gray-400 hover:bg-elev hover:text-amber"><X size={16} /></button>
      </div>
      <div className="min-h-0 flex-1">
        {(loading && !diff) || (diff && diff.path !== t.path && loading) ? <DiffSkeleton /> : diff ? (
          <DiffViewer
            diff={diff}
            context={isWip ? (t.staged ? "staged" : "unstaged") : "commit"}
            rev={t.kind === "commit" ? t.sha : undefined}
            onClose={close}
            onHunkAction={isWip ? onHunk : undefined}
            onLinesAction={isWip ? onLines : undefined}
            onSelectionAction={isWip ? onSelection : undefined}
          />
        ) : <div className="p-6 text-center text-xs text-gray-500">{tx("No se pudo cargar el diff.")}</div>}
      </div>
    </div>
  );
}
