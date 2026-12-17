import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GitBranch, Plus, X, FolderGit2, LayoutPanelLeft } from "lucide-react";
import { useRepoStore } from "../../store/useRepoStore";
import { usePrefs } from "../../store/usePrefs";
import { useToolPrefs } from "../../store/useToolPrefs";
import { ContextMenu, type CtxItem } from "./ContextMenu";
import { tx } from "../../lib/i18n";
import { Sidebar } from "./Sidebar";
export const IS_MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** ↑n ↓n de la rama actual respecto a su upstream, según lo último que git sabe (sin consultar la red). */
function SyncBadge({ t }: { t: { branches: { isHead: boolean; ahead: number; behind: number }[] } }) {
  const b = t.branches.find((x) => x.isHead);
  if (!b || (b.ahead <= 0 && b.behind <= 0)) return null;
  return (
    <span className="ml-1 shrink-0 font-mono text-[12px]" title={`${b.ahead > 0 ? tx("{0} commit(s) por subir", b.ahead) : ""}${b.ahead > 0 && b.behind > 0 ? " · " : ""}${b.behind > 0 ? tx("{0} commit(s) por bajar", b.behind) : ""}`}>
      {b.ahead > 0 && <span className="text-amber">↑{b.ahead}</span>}{b.behind > 0 && <span className="ml-1 text-sky-400">↓{b.behind}</span>}
    </span>
  );
}

const conflictsOf = (t: { status?: { files: { conflicted?: boolean }[] } | null }) => t.status?.files.filter((f) => f.conflicted).length ?? 0;

/** Botón que alterna entre pestañas arriba y pestañas a la izquierda (ramas arriba). */
export function LayoutToggle() {
  const layout = usePrefs((s) => s.tabsLayout);
  const set = usePrefs((s) => s.set);
  const left = layout === "left";
  return (
    <button
      type="button" onClick={() => set({ tabsLayout: left ? "top" : "left" })}
      title={tx("Cambiar distribución de pestañas")} aria-label={tx("Cambiar distribución de pestañas")} aria-pressed={left}
      className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded transition-colors ${left ? "bg-amber/15 text-amber" : "text-gray-400 hover:bg-elev hover:text-amber"}`}
    >
      <LayoutPanelLeft size={14} />
    </button>
  );
}

/** Franja superior fina en modo «pestañas a la izquierda»: zona de arrastre de la ventana + botón de distribución. */
export function TopStrip() {
  return (
    <div data-tauri-drag-region className={`flex h-[var(--h-tab)] shrink-0 select-none items-end justify-end border-b border-line bg-app pr-2 ${IS_MAC ? "pl-[80px]" : "pl-2"}`} />
  );
}

export function RepoTabBar({ vertical = false }: { vertical?: boolean }) {
  const tabs = useRepoStore((s) => s.tabs);
  const activeId = useRepoStore((s) => s.activeId);
  const newTabOpen = useRepoStore((s) => s.newTabOpen);
  const aliases = usePrefs((s) => s.aliases);
  const vtabsWidth = usePrefs((s) => s.vtabsWidth);
  const setPrefs = usePrefs((s) => s.set);
  const refsPanel = usePrefs((s) => s.refsPanel);
  const refsH = usePrefs((s) => s.refsUnderHeight);
  const globalLeft = usePrefs((s) => s.showLeftPanel);
  const wantLeft = useRepoStore((s) => s.tabs.find((t) => t.info.id === s.activeId)?.repoPrefs.showLeftPanel) ?? globalLeft;
  const showUnder = vertical && refsPanel === "under-tabs" && wantLeft && !newTabOpen && !!activeId;
  const { setActive, closeTab, closeOthers, reorderTabs, renameTab, setNewTabOpen, toast, ask } = useRepoStore.getState();
  const [menu, setMenu] = useState<{ x: number; y: number; items: CtxItem[] } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // La rueda del ratón desplaza las pestañas en horizontal y la pestaña activa siempre queda a la vista
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  useEffect(() => {
    scroller.current?.querySelector<HTMLElement>("[data-active-tab='1']")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId, newTabOpen, tabs.length]);

  // Reordenar por arrastre con eventos de puntero (funciona igual en macOS, Windows y Linux)
  const startDrag = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const sx = vertical ? e.clientY : e.clientX;
    let started = false;
    let over: string | null = null;
    const tabAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId ?? null;
    const move = (m: PointerEvent) => {
      if (!started && Math.abs((vertical ? m.clientY : m.clientX) - sx) < 5) return;
      if (!started) { started = true; setDragId(id); document.body.style.userSelect = "none"; window.getSelection()?.removeAllRanges(); }
      over = tabAt(m.clientX, m.clientY);
      setOverId(over);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.userSelect = "";
      if (started) {
        if (over && over !== id) reorderTabs(id, over);
        const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
        window.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", swallow, true), 0);
      }
      setDragId(null); setOverId(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const ctx = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    const t = tabs.find((x) => x.info.id === id);
    if (!t) return;
    const path = t.info.path;
    const fail = (e2: unknown) => toast(e2 && typeof e2 === "object" && "message" in e2 ? String((e2 as { message: unknown }).message) : String(e2));
    setMenu({
      x: e.clientX, y: e.clientY,
      items: [
        { label: tx("Renombrar pestaña…"), onClick: () => rename(id) },
        { sep: true },
        { label: tx("Cerrar"), hint: "⌘W", onClick: () => void closeTab(id) },
        { label: tx("Cerrar las demás"), disabled: tabs.length < 2, onClick: () => void closeOthers(id) },
        { sep: true },
        { label: tx("Abrir en terminal"), onClick: () => void invoke("open_in_terminal", { repoPath: path, terminal: useToolPrefs.getState().terminal || null }).catch(fail) },
        { label: tx("Abrir en el gestor de archivos"), onClick: () => void invoke("reveal_in_file_manager", { repoPath: path }).catch(fail) },
        { label: tx("Copiar ruta"), onClick: () => void navigator.clipboard.writeText(path).then(() => toast(tx("Ruta copiada"), "info")) },
      ],
    });
  };

  const rename = async (id: string) => {
    const t = useRepoStore.getState().tabs.find((x) => x.info.id === id);
    if (!t) return;
    const r = await ask({
      title: tx("Alias de la pestaña"), message: tx("Déjalo vacío para volver al nombre del repositorio."),
      fields: [{ key: "a", label: tx("Alias"), initial: aliases[t.info.path] ?? t.info.name, optional: true }], confirmLabel: tx("Guardar"),
    });
    if (r) renameTab(id, r.a.trim() === t.info.name ? null : r.a);
  };

  if (vertical) {
    return (
      <aside style={{ width: vtabsWidth }} className="relative flex select-none shrink-0 flex-col gap-1 border-r border-line bg-panel p-2" role="tablist" aria-orientation="vertical">
        <div
          role="separator" aria-orientation="vertical" aria-label={tx("Ancho de las pestañas")} title={tx("Arrastra para cambiar el ancho (doble clic: restablecer)")}
          className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize hover:bg-amber/40"
          onDoubleClick={() => setPrefs({ vtabsWidth: 210 })}
          onPointerDown={(e) => {
            e.preventDefault();
            const x0 = e.clientX, w0 = vtabsWidth;
            const move = (m: PointerEvent) => setPrefs({ vtabsWidth: Math.min(480, Math.max(140, Math.round(w0 + m.clientX - x0))) });
            const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
          }}
        />
        <div className="thin-scroll flex min-h-[80px] flex-1 flex-col gap-1 overflow-y-auto pr-1">
          {tabs.map((t) => {
            const active = t.info.id === activeId && !newTabOpen;
            const dirty = (t.status?.files.length ?? 0) > 0;
            const name = aliases[t.info.path] ?? t.info.name;
            return (
              <div
                key={t.info.id} data-tab-id={t.info.id} data-active-tab={active ? "1" : undefined} role="tab" aria-selected={active}
                onPointerDown={(e) => startDrag(e, t.info.id)} onClick={() => setActive(t.info.id)}
                onAuxClick={(e) => { if (e.button === 1) void closeTab(t.info.id); }}
                onContextMenu={(e) => ctx(e, t.info.id)} onDoubleClick={() => void rename(t.info.id)} title={t.info.path}
                className={`group relative flex shrink-0 cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs ${
                  active ? "border-amber/60 bg-elev text-gray-100" : "border-transparent text-gray-400 hover:bg-elev"
                } ${overId === t.info.id && dragId !== t.info.id ? "border-t-2 border-t-amber" : ""} ${dragId === t.info.id ? "opacity-50" : ""}`}
              >
                <FolderGit2 size={14} className="shrink-0 text-gray-500" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{name}</div>
                  {t.status?.branch && (
                    <div className="flex items-center gap-1 truncate font-mono text-[12px] text-amber"><GitBranch size={10} className="shrink-0" /><span className="truncate">{t.status.branch}</span><SyncBadge t={t} /></div>
                  )}
                </div>
                {conflictsOf(t) > 0 && <span className="shrink-0 rounded-full bg-git-conflict px-1.5 font-mono text-[11px] text-white" title={tx("Conflictos")}>{conflictsOf(t)}</span>}
                {dirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-git-modified" title={tx("Cambios sin commitear")} />}
                <button
                  className={`shrink-0 rounded p-0.5 text-gray-500 hover:bg-line hover:text-gray-100 group-hover:opacity-100 ${active ? "opacity-100" : "opacity-0"}`}
                  onClick={(e) => { e.stopPropagation(); void closeTab(t.info.id); }} aria-label={tx("Cerrar pestaña")}
                ><X size={11} /></button>
              </div>
            );
          })}
          {newTabOpen && (
            <div className="relative flex shrink-0 items-center gap-2 rounded-md border border-amber/60 bg-elev px-2.5 py-2 text-xs text-gray-100">
              <Plus size={12} /> <span className="flex-1">{tx("Nueva pestaña")}</span>
              <button className="rounded p-0.5 text-gray-500 hover:bg-line hover:text-gray-100" onClick={() => setNewTabOpen(false)} aria-label={tx("Cerrar")}><X size={11} /></button>
            </div>
          )}
        </div>
        <button className="flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-dashed border-line py-1.5 text-xs text-gray-400 hover:border-amber/50 hover:text-amber"
          onClick={() => setNewTabOpen(true)} title={tx("Nueva pestaña (⌘T)")}><Plus size={13} /> {tx("Nueva pestaña")}</button>
        {showUnder && (
          <div style={{ height: refsH }} className="relative -mx-2 -mb-2 mt-1 flex min-h-[120px] shrink-0 flex-col border-t border-line">
            <div
              role="separator" aria-orientation="horizontal" aria-label={tx("Alto del panel de ramas")} title={tx("Arrastra para cambiar el alto (doble clic: restablecer)")}
              className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize hover:bg-amber/40"
              onDoubleClick={() => setPrefs({ refsUnderHeight: 340 })}
              onPointerDown={(e) => {
                e.preventDefault();
                const y0 = e.clientY, h0 = refsH;
                const move = (m: PointerEvent) => setPrefs({ refsUnderHeight: Math.min(window.innerHeight - 220, Math.max(120, Math.round(h0 - (m.clientY - y0)))) });
                const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
              }}
            />
            <div data-pane="sidebar" tabIndex={-1} className="min-h-0 flex-1 outline-none"><Sidebar /></div>
          </div>
        )}
        {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      </aside>
    );
  }

  return (
    <div data-tauri-drag-region className={`flex h-[var(--h-tab)] shrink-0 select-none items-end gap-0.5 border-b border-line bg-app pr-2 ${IS_MAC ? "pl-[80px]" : "pl-2"}`}>
      <div ref={scroller} className="thin-scroll flex h-full min-w-0 items-end gap-0.5 overflow-x-auto overflow-y-hidden">
      {tabs.map((t) => {
        const active = t.info.id === activeId && !newTabOpen;
        const dirty = (t.status?.files.length ?? 0) > 0;
        const name = aliases[t.info.path] ?? t.info.name;
        return (
          <div
            key={t.info.id}
            data-tab-id={t.info.id}
            data-active-tab={active ? "1" : undefined}
            onPointerDown={(e) => startDrag(e, t.info.id)}
            onClick={() => setActive(t.info.id)}
            onAuxClick={(e) => { if (e.button === 1) void closeTab(t.info.id); }}
            onContextMenu={(e) => ctx(e, t.info.id)}
            onDoubleClick={() => void rename(t.info.id)}
            title={t.info.path}
            className={`group relative flex h-[calc(var(--h-tab)-4px)] min-w-[104px] max-w-[200px] shrink cursor-pointer items-center gap-2 rounded-t-md border border-b-0 px-3 text-xs ${
              active ? "border-line bg-panel text-gray-100" : "border-transparent text-gray-400 hover:bg-elev"
            } ${overId === t.info.id && dragId !== t.info.id ? "border-l-2 border-l-amber" : ""} ${dragId === t.info.id ? "opacity-50" : ""}`}
          >
            {active && <span className="absolute inset-x-0 top-0 h-0.5 rounded-t bg-amber" />}
            <FolderGit2 size={13} className="shrink-0 text-gray-500" />
            <span className="min-w-0 truncate font-medium">{name}</span>
            {t.status?.branch && (
              <span className="flex min-w-0 shrink-[3] items-center gap-1 truncate font-mono text-[12px] text-amber">
                <GitBranch size={10} className="shrink-0" /><span className="truncate">{t.status.branch}</span>
              </span>
            )}
            {t.status?.branch && <SyncBadge t={t} />}
            {conflictsOf(t) > 0 && <span className="shrink-0 rounded-full bg-git-conflict px-1.5 font-mono text-[11px] text-white" title={tx("Conflictos")}>{conflictsOf(t)}</span>}
            {dirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-git-modified" title={tx("Cambios sin commitear")} />}
            <button
              className={`ml-auto shrink-0 rounded p-0.5 text-gray-500 hover:bg-line hover:text-gray-100 group-hover:opacity-100 ${active ? "opacity-100" : "opacity-0"}`}
              onClick={(e) => { e.stopPropagation(); void closeTab(t.info.id); }} aria-label={tx("Cerrar pestaña")}
            >
              <X size={11} />
            </button>
          </div>
        );
      })}
      {newTabOpen && (
        <div data-active-tab="1" className="relative flex h-[calc(var(--h-tab)-4px)] shrink-0 items-center gap-2 rounded-t-md border border-b-0 border-line bg-panel px-3 text-xs text-gray-100">
          <span className="absolute inset-x-0 top-0 h-0.5 rounded-t bg-amber" />
          <Plus size={12} /> {tx("Nueva pestaña")}
          <button className="ml-1 rounded p-0.5 text-gray-500 hover:bg-line hover:text-gray-100" onClick={() => setNewTabOpen(false)} aria-label={tx("Cerrar")}><X size={11} /></button>
        </div>
      )}
      </div>
      <button
        className="mb-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded text-gray-400 hover:bg-elev hover:text-amber"
        onClick={() => setNewTabOpen(true)} title={tx("Nueva pestaña (⌘T)")}
      >
        <Plus size={15} />
      </button>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}
