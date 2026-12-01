import { useEffect, useRef, useState } from "react";

import { tx } from "../../lib/i18n";
/** Marca de cambio en el mapa: posición y tamaño como fracción (0..1) de la altura total del archivo. */
export interface Mark {
  top: number;
  height: number;
  kind: "add" | "del" | "mod";
}

const COLOR: Record<Mark["kind"], string> = {
  add: "bg-git-added",
  del: "bg-git-deleted",
  mod: "bg-git-modified",
};

/** Barra vertical junto al diff, como la de GitKraken: una marca roja/verde/naranja por cada cambio, en su posición
 *  dentro del archivo COMPLETO, y un recuadro con la zona que se está viendo. Pulsar o arrastrar desplaza el diff. */
export default function ChangeMap({ marks, getScroller }: { marks: Mark[]; getScroller: () => HTMLElement | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState({ top: 0, height: 1 });
  const dragging = useRef(false);

  useEffect(() => {
    let el: HTMLElement | null = null;
    let ro: ResizeObserver | null = null;
    const update = () => {
      if (!el) return;
      const sh = Math.max(1, el.scrollHeight);
      setThumb({ top: el.scrollTop / sh, height: Math.min(1, el.clientHeight / sh) });
    };
    // CodeMirror mide el contenido de forma diferida: se vuelve a enganchar el scroll tras montarse.
    const attach = () => {
      const next = getScroller();
      if (next === el) { update(); return; }
      if (el) el.removeEventListener("scroll", update);
      ro?.disconnect();
      el = next;
      if (!el) return;
      el.addEventListener("scroll", update, { passive: true });
      ro = new ResizeObserver(update);
      ro.observe(el);
      update();
    };
    attach();
    const timers = [60, 250, 800].map((ms) => window.setTimeout(attach, ms));
    return () => {
      timers.forEach(window.clearTimeout);
      if (el) el.removeEventListener("scroll", update);
      ro?.disconnect();
    };
  }, [getScroller, marks]);

  const seek = (clientY: number) => {
    const el = getScroller();
    const r = box.current?.getBoundingClientRect();
    if (!el || !r || r.height === 0) return;
    const f = Math.min(1, Math.max(0, (clientY - r.top) / r.height));
    el.scrollTop = f * el.scrollHeight - el.clientHeight / 2;
  };

  const overflow = thumb.height < 0.999;

  return (
    <div
      ref={box}
      aria-hidden
      title={tx("Mapa de cambios: pulsa o arrastra para moverte por el archivo")}
      className="relative w-4 shrink-0 cursor-pointer touch-none select-none border-l border-line bg-panel"
      onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); seek(e.clientY); }}
      onPointerMove={(e) => { if (dragging.current) seek(e.clientY); }}
      onPointerUp={(e) => { dragging.current = false; e.currentTarget.releasePointerCapture(e.pointerId); }}
    >
      {overflow && (
        <div
          className="pointer-events-none absolute inset-x-0 border-y border-white/25 bg-white/15"
          style={{ top: `${thumb.top * 100}%`, height: `${Math.max(thumb.height * 100, 1.5)}%` }}
        />
      )}
      {marks.map((m, i) => (
        <div
          key={i}
          className={`pointer-events-none absolute inset-x-0.5 rounded-[1px] ${COLOR[m.kind]}`}
          style={{ top: `${m.top * 100}%`, height: `${m.height * 100}%`, minHeight: 3 }}
        />
      ))}
    </div>
  );
}
