import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GitBranch, Plus, X, FolderGit2 } from "lucide-react";
import { useRepoStore } from "../../store/useRepoStore";
import { usePrefs } from "../../store/usePrefs";
import { ContextMenu, type CtxItem } from "./ContextMenu";
import { tx } from "../../lib/i18n";
const IS_MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

export function RepoTabBar() {
  const tabs = useRepoStore((s) => s.tabs);
  const activeId = useRepoStore((s) => s.activeId);
  const newTabOpen = useRepoStore((s) => s.newTabOpen);
  const aliases = usePrefs((s) => s.aliases);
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
    const sx = e.clientX;
    let started = false;
    let over: string | null = null;
    const tabAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId ?? null;
    const move = (m: PointerEvent) => {
      if (!started && Math.abs(m.clientX - sx) < 5) return;
      if (!started) { started = true; setDragId(id); }
      over = tabAt(m.clientX, m.clientY);
      setOverId(over);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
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
        { label: tx("Abrir en terminal"), onClick: () => void invoke("open_in_terminal", { repoPath: path }).catch(fail) },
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

  return (
    <div data-tauri-drag-region className={`flex h-[var(--h-tab)] shrink-0 items-end gap-0.5 border-b border-line bg-app pr-2 ${IS_MAC ? "pl-[80px]" : "pl-2"}`}>
      <div ref={scroller} className="no-scrollbar flex h-full min-w-0 items-end gap-0.5 overflow-x-auto overflow-y-hidden">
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
            className={`group relative flex h-[calc(var(--h-tab)-4px)] min-w-[64px] max-w-[220px] shrink cursor-pointer items-center gap-2 rounded-t-md border border-b-0 px-3 text-xs ${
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
