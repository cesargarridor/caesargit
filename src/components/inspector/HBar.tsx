import { useEffect, useRef, type RefObject } from "react";

/**
 * Barra de scroll horizontal siempre visible, pegada al borde inferior del visor.
 * Los editores de CodeMirror miden todo el archivo de alto, así que su barra nativa queda al final del documento (fuera de la vista):
 * se oculta (.hscroll-host) y esta barra mueve a la vez todos los `.cm-scroller` de dentro del contenedor.
 */
export function useHBar(host: RefObject<HTMLElement | null>) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = host.current;
    const b = bar.current;
    if (!h || !b) return;
    const inner = b.firstElementChild as HTMLElement;
    let scs: HTMLElement[] = [];
    let busy = false;
    const sync = (left: number, from: EventTarget | null) => {
      if (busy) return;
      busy = true;
      if (from !== b) b.scrollLeft = left;
      for (const s of scs) if (s !== from) s.scrollLeft = left;
      busy = false;
    };
    const onScroller = (e: Event) => sync((e.target as HTMLElement).scrollLeft, e.target);
    const onBar = () => sync(b.scrollLeft, b);
    const measure = () => {
      const next = Array.from(h.querySelectorAll<HTMLElement>(".cm-scroller"));
      for (const s of scs) if (!next.includes(s)) s.removeEventListener("scroll", onScroller);
      for (const s of next) if (!scs.includes(s)) s.addEventListener("scroll", onScroller, { passive: true });
      scs = next;
      const extra = Math.max(0, ...scs.map((s) => s.scrollWidth - s.clientWidth));
      b.style.display = extra > 1 ? "block" : "none";
      inner.style.width = `${b.clientWidth + extra}px`;
    };
    const mo = new MutationObserver(measure);
    mo.observe(h, { childList: true, subtree: true });
    const ro = new ResizeObserver(measure);
    ro.observe(h);
    b.addEventListener("scroll", onBar, { passive: true });
    measure();
    return () => {
      mo.disconnect(); ro.disconnect();
      b.removeEventListener("scroll", onBar);
      for (const s of scs) s.removeEventListener("scroll", onScroller);
    };
  }, [host]);
  return bar;
}

export function HBar({ barRef }: { barRef: RefObject<HTMLDivElement> }) {
  return (
    <div ref={barRef} className="thin-scroll shrink-0 overflow-x-auto overflow-y-hidden border-t border-line/60" style={{ display: "none" }}>
      <div style={{ height: 1 }} />
    </div>
  );
}
