import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Archive, Check, Cloud, Monitor, Tag } from "lucide-react";
import { laneColor } from "./GraphCell";
import { beginRefDrag, dropAttrs } from "./DragDropLayer";
import type { RefLabel } from "../../types/git";
import { useRepoStore } from "../../store/useRepoStore";
import { gitActions } from "../layout/ActionToolbar";

export interface PillModel {
  key: string;
  /** nombre mostrado (rama local fusionada con su remota, tag o stash) */
  label: string;
  local: boolean;
  head: boolean;
  /** remotas completas ("origin/main") fusionadas en la pill */
  remotes: string[];
  tag: boolean;
  stash: boolean;
}

const remoteBranch = (full: string) => full.slice(full.indexOf("/") + 1);
const remoteName = (full: string) => (full.includes("/") ? full.slice(0, full.indexOf("/")) : "origin");

/** Agrupa refs de un commit: local+remota de la misma rama en una sola pill. */
export function groupRefs(refs: RefLabel[]): PillModel[] {
  const pills: PillModel[] = [];
  const byLocal = new Map<string, PillModel>();
  for (const r of refs) {
    if (r.kind === "local" || r.kind === "head") {
      const p: PillModel = { key: `l:${r.name}`, label: r.name, local: true, head: r.kind === "head", remotes: [], tag: false, stash: false };
      byLocal.set(r.name, p);
      pills.push(p);
    }
  }
  for (const r of refs) {
    if (r.kind !== "remote" || /\/HEAD$/.test(r.name)) continue;
    const p = byLocal.get(remoteBranch(r.name));
    if (p) p.remotes.push(r.name);
    else pills.push({ key: `r:${r.name}`, label: r.name, local: false, head: false, remotes: [r.name], tag: false, stash: false });
  }
  for (const r of refs) {
    if (r.kind === "tag") pills.push({ key: `t:${r.name}`, label: r.name, local: false, head: false, remotes: [], tag: true, stash: false });
    else if (r.kind === "stash") pills.push({ key: `s:${r.name}`, label: r.name, local: false, head: false, remotes: [], tag: false, stash: true });
  }
  return pills.sort((a, b) => Number(b.head) - Number(a.head));
}

/** Nombre de ref corto usable en filtros/hide/solo. */
export const pillRefName = (p: PillModel) => (p.local || p.tag || p.stash ? p.label : p.remotes[0] ?? p.label);

interface PillProps {
  pill: PillModel;
  /** índice de carril de la fila (color por defecto) */
  lane: number;
  /** carril personalizado por rama */
  custom?: number;
  onContext?: (e: React.MouseEvent, p: PillModel) => void;
  onHover?: (on: boolean) => void;
}

export function BranchPill({ pill, lane, custom, onContext, onHover }: PillProps) {
  const color = laneColor(custom ?? lane);
  const draggable = !pill.tag && !pill.stash;
  const style: React.CSSProperties = pill.head
    ? { background: "rgb(var(--c-accent))", color: "rgb(var(--c-on-accent))", borderColor: "rgb(var(--c-accent))" }
    : { background: `color-mix(in srgb, ${color} 20%, transparent)`, color, borderColor: `color-mix(in srgb, ${color} 55%, transparent)` };
  const tip = [pill.local ? `Local: ${pill.label}` : "", ...pill.remotes.map((r) => `Remota: ${r}`), pill.tag ? `Tag: ${pill.label}` : "", pill.stash ? `Stash: ${pill.label}` : ""]
    .filter(Boolean).join("\n");
  const dropProps = pill.local ? dropAttrs.pill(pill.label, "local", pill.remotes[0] ? remoteName(pill.remotes[0]) : undefined)
    : pill.remotes.length ? dropAttrs.pill(pill.remotes[0], "remote") : {};
  return (
    <span
      {...dropProps}
      title={tip + (pill.stash || pill.head ? "" : " (doble clic: checkout)")}
      onPointerDown={draggable ? (e) => beginRefDrag(e, pill.local ? { name: pill.label, kind: "local" } : { name: pill.remotes[0], kind: "remote", remote: remoteName(pill.remotes[0]) }) : undefined}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        // doble clic en una etiqueta = checkout a esa rama (la remota crea/actualiza su rama local de seguimiento)
        e.stopPropagation();
        if (pill.stash || pill.head) return;
        if (pill.local || pill.tag) void gitActions.checkout(pill.label);
        else if (pill.remotes[0]) void useRepoStore.getState().act("checkout_remote_branch", { remoteBranch: pill.remotes[0] });
      }}
      onContextMenu={(e) => { if (onContext) { e.preventDefault(); e.stopPropagation(); onContext(e, pill); } }}
      onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)}
      className={`inline-flex select-none min-w-0 max-w-full shrink items-center gap-1 rounded-[10px] border px-1.5 py-px font-mono text-[13px] leading-4 transition-shadow data-[drop-hot]:ring-2 data-[drop-hot]:ring-amber ${draggable ? "cursor-grab active:cursor-grabbing" : ""} ${pill.head ? "font-semibold" : ""}`}
      style={style}
    >
      {pill.head && <Check size={11} strokeWidth={3} className="shrink-0" />}
      {pill.local && !pill.head && <Monitor size={11} className="shrink-0" />}
      {pill.local && pill.head && <Monitor size={11} className="shrink-0 opacity-70" />}
      {pill.remotes.length > 0 && <Cloud size={11} className="shrink-0" />}
      {pill.tag && <Tag size={11} className="shrink-0" />}
      {pill.stash && <Archive size={11} className="shrink-0" />}
      <span className="truncate">{pill.label}</span>
    </span>
  );
}

/** Contenido de la columna BRANCH/TAG de una fila. */
export function PillGroup({
  pills, lane, branchColors, onContext, onHoverLane, connect,
}: {
  pills: PillModel[];
  lane: number;
  branchColors: Record<string, number>;
  onContext: (e: React.MouseEvent, p: PillModel) => void;
  onHoverLane: (lane: number | null) => void;
  /** línea de conexión pill -> nodo */
  connect: boolean;
}) {
  const [open, setOpen] = useState<{ x: number; y: number } | null>(null);
  const chip = useRef<HTMLSpanElement>(null);
  const timer = useRef<number>();
  const show = () => {
    window.clearTimeout(timer.current);
    const r = chip.current?.getBoundingClientRect();
    if (r) setOpen({ x: r.left, y: r.bottom + 6 });
  };
  const hide = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(null), 140); };
  if (pills.length === 0) return null;
  const first = pills[0];
  const rest = pills.slice(1);
  const custom = (p: PillModel) => branchColors[pillRefName(p)] ?? branchColors[p.label];
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <BranchPill pill={first} lane={lane} custom={custom(first)} onContext={onContext} onHover={(on) => onHoverLane(on ? lane : null)} />
      {rest.length > 0 && (
        <span
          ref={chip}
          className="inline-flex shrink-0 cursor-default items-center gap-1 rounded-[10px] bg-elev px-1.5 font-mono text-[12px] leading-4 text-gray-400 ring-1 ring-line transition-colors hover:text-amber hover:ring-amber/60"
          onMouseEnter={show}
          onMouseLeave={hide}
          title={rest.map((p) => p.label).join(", ")}
        >
          {rest.slice(0, 3).map((p) => (
            <span key={p.key} className="shrink-0">
              {p.tag ? <Tag size={10} /> : p.stash ? <Archive size={10} /> : p.local ? <Monitor size={10} /> : <Cloud size={10} />}
            </span>
          ))}
          <span>{rest.length > 1 ? `+${rest.length}` : "+1"}</span>
        </span>
      )}
      {connect && <span className="h-px min-w-1 flex-1" style={{ background: laneColor(custom(first) ?? lane), opacity: 0.55 }} />}
      {open && (
        <RefsPopover at={open} pills={pills} lane={lane} custom={custom} onContext={onContext} onEnter={() => window.clearTimeout(timer.current)} onLeave={hide} />
      )}
    </div>
  );
}

const KIND_LABEL = (p: PillModel) => (p.stash ? "Stash" : p.tag ? "Tag" : p.local && p.remotes.length ? "Local + remota" : p.local ? "Local" : "Remota");

/** Lista flotante con todas las refs de un commit. Va en un portal (fuera de las filas virtualizadas/transformadas) y se mantiene dentro de la ventana. */
function RefsPopover({ at, pills, lane, custom, onContext, onEnter, onLeave }: {
  at: { x: number; y: number };
  pills: PillModel[];
  lane: number;
  custom: (p: PillModel) => number | undefined;
  onContext: (e: React.MouseEvent, p: PillModel) => void;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y, ready: false });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, m = 8;
    const left = Math.min(Math.max(m, at.x), window.innerWidth - w - m);
    let top = at.y;
    if (top + h > window.innerHeight - m) top = Math.max(m, at.y - h - 32); // sin sitio abajo: se abre hacia arriba
    setPos({ left, top, ready: true });
  }, [at.x, at.y, pills.length]);
  return createPortal(
    <div
      ref={box}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      className="fixed z-[200] flex w-max min-w-[220px] max-w-[min(360px,calc(100vw-16px))] flex-col overflow-hidden rounded-lg border border-line bg-panel shadow-pop"
      style={{ left: pos.left, top: pos.top, opacity: pos.ready ? 1 : 0, transition: "opacity .12s" }}
    >
      <div className="border-b border-line bg-elev px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
        {pills.length} referencias en este commit
      </div>
      <div className="thin-scroll flex max-h-[min(50vh,320px)] flex-col gap-0.5 overflow-y-auto p-1.5">
        {pills.map((p) => (
          <div key={p.key} className="flex items-center justify-between gap-3 rounded px-1.5 py-1 hover:bg-elev">
            <BranchPill pill={p} lane={lane} custom={custom(p)} onContext={onContext} />
            <span className="shrink-0 text-[11px] text-gray-500">{KIND_LABEL(p)}</span>
          </div>
        ))}
      </div>
      <div className="border-t border-line px-3 py-1 text-[11px] text-gray-500">Doble clic: checkout · clic derecho: más opciones</div>
    </div>,
    document.body,
  );
}
