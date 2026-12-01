import { useState } from "react";
import { Check, Loader2, X, XCircle } from "lucide-react";
import { useRepoStore } from "../../store/useRepoStore";
import { useHookRuns, type HookRun } from "../../store/useHookRuns";

import { tx } from "../../lib/i18n";
const norm = (p: string) => p.split("\\").join("/").replace("//?/", "").replace(/\/+$/, "").toLowerCase();

/** Barra bajo la barra de herramientas con los hooks de git en marcha (pre-commit, commit-msg...), como GitKraken. */
export default function HookBanner() {
  const runs = useHookRuns((s) => s.runs);
  const dismiss = useHookRuns((s) => s.dismiss);
  const repo = useRepoStore((s) => s.tabs.find((t) => t.info.id === s.activeId)?.info.path);
  const [logId, setLogId] = useState<number | null>(null);
  const mine = repo ? runs.filter((r) => norm(r.repo) === norm(repo)) : [];
  const log = runs.find((r) => r.id === logId) ?? null;
  if (!mine.length && !log) return null;
  return (
    <>
      {mine.map((r) => <Row key={r.id} run={r} onLog={() => setLogId(r.id)} onClose={() => dismiss(r.id)} />)}
      {log && <LogModal run={log} onClose={() => setLogId(null)} />}
    </>
  );
}

const TONE = {
  running: "border-[#2f5d9e] bg-[#1d3b66]",
  ok: "border-green-600/60 bg-green-700/80",
  error: "border-red-500/60 bg-red-800/80",
} as const;

function Row({ run, onLog, onClose }: { run: HookRun; onLog: () => void; onClose: () => void }) {
  const last = run.lines[run.lines.length - 1] ?? "";
  const fin = run.status !== "running";
  return (
    <div data-testid="hook-banner" data-status={run.status} className={`flex items-center gap-3 border-b px-4 py-1.5 text-xs text-white ${TONE[run.status]}`}>
      {run.status === "running" && <Loader2 size={14} className="shrink-0 animate-spin" />}
      {run.status === "ok" && <Check size={14} className="shrink-0" />}
      {run.status === "error" && <XCircle size={14} className="shrink-0" />}
      <span className="shrink-0 font-semibold">{run.hook}:</span>
      <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-white/90">
        {run.status === "error" ? "ha fallado" + (last ? ` — ${last}` : "") : last || (fin ? tx("correcto") : tx("ejecutando…"))}
      </span>
      <button className="shrink-0 rounded border border-white/40 px-2.5 py-0.5 font-medium hover:bg-white/15" onClick={onLog}>{tx("View Log")}</button>
      {run.status === "error" && (
        <button className="shrink-0 rounded p-1 hover:bg-white/15" title={tx("Cerrar")} aria-label={tx("Cerrar")} onClick={onClose}><X size={14} /></button>
      )}
    </div>
  );
}

function LogModal({ run, onClose }: { run: HookRun; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onMouseDown={onClose}>
      <div className="flex max-h-[70vh] w-[min(760px,90vw)] flex-col rounded-lg border border-line bg-panel shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <span className="text-sm font-semibold text-gray-100">{run.hook}</span>
          <span className={`rounded px-1.5 py-px text-[11px] ${run.status === "error" ? "bg-red-700 text-white" : run.status === "ok" ? "bg-green-700 text-white" : "bg-[#1d3b66] text-white"}`}>
            {run.status === "running" ? tx("en marcha") : run.status === "ok" ? tx("correcto") : tx("fallo")}
          </span>
          <button className="ml-auto rounded p-1 hover:bg-elev" aria-label={tx("Cerrar")} onClick={onClose}><X size={14} /></button>
        </div>
        <pre data-testid="hook-log" className="min-h-[120px] flex-1 overflow-auto whitespace-pre-wrap break-words px-4 py-3 font-mono text-[12px] leading-relaxed text-gray-200">
          {run.lines.length ? run.lines.join("\n") : tx("(el hook no ha escrito nada)")}
        </pre>
      </div>
    </div>
  );
}
