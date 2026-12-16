import { EmptyState, DiffSkeleton } from "../layout/Visuals";
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Decoration, EditorView, GutterMarker, WidgetType, gutter, keymap, lineNumbers, type DecorationSet,
} from "@codemirror/view";
import { EditorState, RangeSetBuilder, StateEffect, StateField, type Text as CMText } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { Change, MergeView, unifiedMergeView, goToNextChunk, goToPreviousChunk, getChunks, getOriginalDoc } from "@codemirror/merge";
import { ChevronDown, ChevronUp, Columns2, Eye, Pencil, Rows2, Save, Search, Text, X } from "lucide-react";
import { useRepoStore } from "../../store/useRepoStore";
import type { DiffFile, HunkAction } from "../../types/git";
import { graphiteHighlight, graphiteTheme, langFor, useEditorDark } from "./cmTheme";
import { useDiffPrefs, isImage, type ContextSize, type DiffMode } from "./fileUtils";
import ImageDiff from "./ImageDiff";
import ChangeMap, { type Mark } from "./ChangeMap";
import { HBar, useHBar } from "./HBar";
import { openViewerSearch, viewerSearch } from "./viewerSearch";

import { tx } from "../../lib/i18n";
/** Marcas del mapa de cambios a partir de los «chunks» de CodeMirror (posiciones en el documento modificado). */
/**
 * Marcas del mapa de cambios en la posición REAL de cada cambio en pantalla. Lo que se ve tiene más filas que el texto nuevo:
 * en Split el lado más corto se rellena con huecos hasta igualar al otro, y en Inline las líneas borradas se muestran dentro
 * del documento. Medir con las líneas del texto nuevo desplazaba las marcas y parecía que el rojo y el verde estaban cambiados.
 */
function marksFromChunks(chunks: readonly { fromA: number; toA: number; fromB: number; toB: number }[], docA: CMText, docB: CMText, inline: boolean): Mark[] {
  const lines = (d: CMText, from: number, to: number) => (to > from ? d.lineAt(Math.min(to - 1, d.length)).number - d.lineAt(Math.min(from, d.length)).number + 1 : 0);
  const rows: { top: number; h: number; kind: Mark["kind"] }[] = [];
  let extra = 0;
  for (const c of chunks) {
    const a = lines(docA, c.fromA, c.toA);
    const b = lines(docB, c.fromB, c.toB);
    const h = Math.max(1, inline ? a + b : Math.max(a, b));
    rows.push({ top: docB.lineAt(Math.min(c.fromB, docB.length)).number - 1 + extra, h, kind: b === 0 ? "del" : a === 0 ? "add" : "mod" });
    extra += inline ? a : Math.max(0, a - b);
  }
  const total = Math.max(1, docB.lines + extra);
  return rows.map((r) => ({ top: r.top / total, height: r.h / total, kind: r.kind }));
}

// compatibilidad con importadores antiguos
export { graphiteHighlight, graphiteTheme, langFor } from "./cmTheme";

export type DiffContext = "unstaged" | "staged" | "commit";

interface Props {
  diff: DiffFile;
  context: DiffContext;
  /** sha del commit (contexto commit/compare) para «View file» e imágenes */
  rev?: string;
  /** revisiones explícitas (comparaciones); null = lado inexistente */
  revs?: { old: string | null; new: string | null };
  onClose?: () => void;
  onHunkAction?: (hunkIndex: number, action: HunkAction) => void;
  onLinesAction?: (hunkIndex: number, lineIndices: number[], action: "stage" | "unstage") => void;
  /** stage/unstage de lo seleccionado con el ratón: líneas enteras o partes de una línea (offsets en caracteres) */
  onSelectionAction?: (hunkIndex: number, selections: TextSel[], action: "stage" | "unstage") => void;
}

export interface TextSel { index: number; from?: number; to?: number }

interface LineRef { hunk: number; idx: number } // idx -1 = cabecera

const toggleSel = StateEffect.define<number>();
const clearSel = StateEffect.define<null>();
const selField = StateField.define<Set<number>>({
  create: () => new Set(),
  update(v, tr) {
    let out = v;
    for (const e of tr.effects) {
      if (e.is(toggleSel)) {
        out = new Set(out);
        if (out.has(e.value)) out.delete(e.value);
        else out.add(e.value);
      } else if (e.is(clearSel)) out = new Set();
    }
    return out;
  },
});

class PickMarker extends GutterMarker {
  constructor(readonly on: boolean) { super(); }
  eq(o: PickMarker) { return o.on === this.on; }
  toDOM() {
    const d = document.createElement("span");
    d.className = "cm-pick" + (this.on ? " on" : "");
    d.textContent = this.on ? "■" : "□";
    return d;
  }
}
class TextMarker extends GutterMarker {
  constructor(readonly text: string) { super(); }
  eq(o: TextMarker) { return o.text === this.text; }
  toDOM() {
    const d = document.createElement("span");
    d.className = "cm-ln";
    d.textContent = this.text;
    return d;
  }
}
class HunkBtns extends WidgetType {
  constructor(
    readonly hunk: number,
    readonly buttons: { label: string; action: HunkAction }[],
    readonly cb: (h: number, a: HunkAction) => void,
  ) { super(); }
  eq(o: HunkBtns) { return o.hunk === this.hunk && o.buttons.map((b) => b.label).join() === this.buttons.map((b) => b.label).join(); }
  toDOM() {
    const w = document.createElement("span");
    w.className = "cm-hunk-btns";
    for (const b of this.buttons) {
      const btn = document.createElement("button");
      btn.textContent = b.label;
      btn.onmousedown = (e) => { e.preventDefault(); this.cb(this.hunk, b.action); };
      w.appendChild(btn);
    }
    return w;
  }
  ignoreEvent() { return true; }
}

/* ---------- vista de archivo completo / editor ---------- */

function CodeView({ path, text, editable, onSave, onDirty, getDoc }: {
  path: string; text: string; editable: boolean; onSave?: (content: string) => void; onDirty?: (d: boolean) => void;
  getDoc?: React.MutableRefObject<(() => string) | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const dark = useEditorDark();
  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  const dirtyRef = useRef(onDirty);
  dirtyRef.current = onDirty;
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const view = new EditorView({
      parent: el,
      state: EditorState.create({
        doc: text,
        extensions: [
          lineNumbers(), graphiteTheme(dark), graphiteHighlight, langFor(path), ...viewerSearch,
          ...(editable
            ? [
                history(),
                keymap.of([
                  { key: "Mod-s", preventDefault: true, run: (v) => { saveRef.current?.(v.state.doc.toString()); return true; } },
                  ...defaultKeymap, ...historyKeymap,
                ]),
                EditorView.updateListener.of((u) => { if (u.docChanged) dirtyRef.current?.(true); }),
              ]
            : [EditorState.readOnly.of(true), EditorView.editable.of(false)]),
        ],
      }),
    });
    if (getDoc) getDoc.current = () => view.state.doc.toString();
    if (editable) view.focus();
    return () => { if (getDoc) getDoc.current = null; view.destroy(); };
  }, [text, path, editable, dark]);
  const bar = useHBar(host);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={host} className="hscroll-host min-h-0 flex-1 overflow-auto" />
      <HBar barRef={bar} />
    </div>
  );
}

const CONTEXTS: { v: ContextSize; l: string }[] = [
  { v: 3, l: "3 líneas" }, { v: 10, l: "10 líneas" }, { v: 25, l: "25 líneas" }, { v: "full", l: tx("Archivo completo") },
];

/* ---------- componente ---------- */

/** Conserva la MISMA referencia mientras el contenido no cambie: un refresco del repo que devuelve el mismo diff no reconstruye el editor (era lo que hacía parpadear el código). */
function useStable<T>(v: T): T {
  const ref = useRef(v);
  if (ref.current !== v && JSON.stringify(ref.current) !== JSON.stringify(v)) ref.current = v;
  return ref.current;
}

/** Si algo falla al pintar el diff, se muestra un aviso con «Reintentar» en vez de dejar el panel en blanco. */
class DiffBoundary extends Component<{ children: ReactNode; resetKey: string }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() { return { err: true }; }
  componentDidUpdate(p: { resetKey: string }) { if (p.resetKey !== this.props.resetKey && this.state.err) this.setState({ err: false }); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-gray-400">
        <span>{tx("No se pudo mostrar el diff.")}</span>
        <button className="rounded border border-line px-3 py-1 hover:border-amber hover:text-amber" onClick={() => this.setState({ err: false })}>{tx("Reintentar")}</button>
      </div>
    );
  }
}

export default function DiffViewer(props: Props) {
  return <DiffBoundary resetKey={props.diff.path + (props.rev ?? "")}><DiffViewerInner {...props} /></DiffBoundary>;
}

function DiffViewerInner(props: Props) {
  const { context, rev, revs, onClose } = props;
  const diff = useStable(props.diff);
  const prefs = useDiffPrefs();
  const { mode, ignoreWhitespace, wordDiff, context: ctxSize } = prefs;
  const run = useRepoStore((s) => s.run);
  const dark = useEditorDark();
  const [cur, setCur] = useState(0);
  const [selCount, setSelCount] = useState(0);
  const [pick, setPick] = useState<{ hunk: number; sels: TextSel[] } | null>(null);
  const [body, setBody] = useState<"diff" | "file" | "edit">("diff");
  const [fileText, setFileText] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [svgText, setSvgText] = useState(false);
  const docGetter = useRef<(() => string) | null>(null);
  const [total, setTotal] = useState(diff.hunks.length);
  const [marks, setMarks] = useState<Mark[]>([]);
  const host = useRef<HTMLDivElement>(null);
  const hbar = useHBar(host);
  // El elemento que de verdad hace scroll (según el modo es el contenedor o el MergeView): el primero con desbordamiento.
  const getScroller = useCallback((): HTMLElement | null => {
    const h = host.current;
    if (!h) return null;
    const cands = [h, ...Array.from(h.querySelectorAll<HTMLElement>(".cm-mergeView, .cm-scroller"))];
    return cands.find((e) => e.scrollHeight > e.clientHeight + 1) ?? h;
  }, []);
  const viewRef = useRef<EditorView | null>(null);
  const mergeRef = useRef<MergeView | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const selHunk = useRef<number | null>(null);
  const hunkStarts = useRef<number[]>([]);
  const editable = context !== "commit" && !revs;
  // posición de scroll: al reconstruir el editor por un cambio real del archivo se vuelve donde se estaba
  const scrollMemo = useRef<{ path: string; mode: string; ctx: string; top: number; left: number } | null>(null);
  const remember = () => {
    const sc = getScroller();
    if (sc) scrollMemo.current = { path: diff.path, mode, ctx: String(ctxSize), top: sc.scrollTop, left: sc.scrollLeft };
  };
  const restore = (): boolean => {
    const m = scrollMemo.current;
    if (!m || m.path !== diff.path || m.mode !== mode || m.ctx !== String(ctxSize)) return false;
    requestAnimationFrame(() => { const sc = getScroller(); if (sc) { sc.scrollTop = m.top; sc.scrollLeft = m.left; } });
    return true;
  };

  const built = useMemo(() => {
    const lines: string[] = [];
    const refs: LineRef[] = [];
    const nums: string[] = [];
    const starts: number[] = [];
    diff.hunks.forEach((h, hi) => {
      starts.push(lines.length + 1);
      lines.push(h.header);
      refs.push({ hunk: hi, idx: -1 });
      nums.push("");
      h.lines.forEach((l, li) => {
        lines.push((l.kind === "add" ? "+" : l.kind === "del" ? "-" : " ") + l.content);
        refs.push({ hunk: hi, idx: li });
        nums.push(`${l.oldNo ?? ""}${l.oldNo != null && l.newNo != null ? "·" : ""}${l.newNo ?? ""}`);
      });
    });
    const orig: string[] = [];
    const mod: string[] = [];
    const origNums: string[] = [];
    const origRefs: (LineRef | null)[] = [];
    const modRefs: (LineRef | null)[] = [];
    const modNums: string[] = [];
    // Diferencias EXACTAS (las de git) como rangos de caracteres en cada texto. Se las damos al editor en vez de dejar que
    // las calcule: con el archivo completo (miles de líneas) su algoritmo se rinde y marca como cambiado todo lo que hay
    // detrás de la primera diferencia.
    const changes: Change[] = [];
    let oOff = 0;
    let mOff = 0;
    let run: { fromA: number; toA: number; fromB: number; toB: number } | null = null;
    const flush = () => { if (run) changes.push(new Change(run.fromA, run.toA, run.fromB, run.toB)); run = null; };
    const advance = (kind: "ctx" | "add" | "del", text: string) => {
      const len = text.length + 1; // +1: salto de línea
      if (kind === "ctx") { flush(); oOff += len; mOff += len; return; }
      if (!run) run = { fromA: oOff, toA: oOff, fromB: mOff, toB: mOff };
      if (kind === "del") { oOff += len; run.toA = oOff; } else { mOff += len; run.toB = mOff; }
    };
    diff.hunks.forEach((h, hi) => {
      if (hi > 0) { orig.push("⋯"); mod.push("⋯"); origNums.push("⋯"); modNums.push("⋯"); origRefs.push(null); modRefs.push(null); advance("ctx", "⋯"); }
      h.lines.forEach((l, li) => {
        if (l.kind !== "add") { orig.push(l.content); origNums.push(String(l.oldNo ?? "")); origRefs.push({ hunk: hi, idx: li }); }
        if (l.kind !== "del") { mod.push(l.content); modNums.push(String(l.newNo ?? "")); modRefs.push({ hunk: hi, idx: li }); }
        advance(l.kind, l.content);
      });
    });
    flush();
    const origText = orig.join("\n");
    const modText = mod.join("\n");
    const exact = changes.map((c) => new Change(Math.min(c.fromA, origText.length), Math.min(c.toA, origText.length), Math.min(c.fromB, modText.length), Math.min(c.toB, modText.length)));
    return { text: lines.join("\n"), refs, nums, starts, orig: origText, mod: modText, origNums, modNums, origRefs, modRefs, exact };
  }, [diff]);
  hunkStarts.current = built.starts;

  // reset al cambiar de archivo
  useEffect(() => { setBody("diff"); setFileText(null); setDirty(false); setSvgText(false); }, [diff.path, rev]);

  const showImage = isImage(diff.path) && !(svgText && diff.path.toLowerCase().endsWith(".svg"));

  useEffect(() => {
    const el = host.current;
    if (!el || body !== "diff" || showImage) return;
    el.innerHTML = "";
    viewRef.current = null;
    mergeRef.current = null;
    selHunk.current = null;
    setSelCount(0);
    setPick(null);
    setCur(0);
    setTotal(diff.hunks.length);
    setMarks([]);
    if (diff.binary || diff.hunks.length === 0) return;
    const base = [graphiteTheme(dark), graphiteHighlight, langFor(diff.path), ...viewerSearch, EditorState.readOnly.of(true), EditorView.editable.of(false)];
    // Con «Archivo completo» no se pliega nada: se ve todo el texto del archivo y el mapa lateral enseña dónde están los cambios.
    const collapse = ctxSize === "full" ? undefined : { margin: 4, minSize: 8 };

    if (mode === "split") {
      const mv = new MergeView({
        parent: el,
        a: { doc: built.orig, extensions: [...base, lineNumbers({ formatNumber: (n) => built.origNums[n - 1] ?? String(n) })] },
        b: { doc: built.mod, extensions: [...base, lineNumbers({ formatNumber: (n) => built.modNums[n - 1] ?? String(n) })] },
        highlightChanges: true,
        gutter: true,
        collapseUnchanged: collapse,
        diffConfig: { override: () => built.exact },
      });
      mergeRef.current = mv;
      const chunks = getChunks(mv.b.state)?.chunks ?? [];
      setTotal(chunks.length);
      setMarks(marksFromChunks(chunks, mv.a.state.doc, mv.b.state.doc, false));
      // al abrir, se coloca el primer cambio a la vista (el archivo completo empieza arriba del todo)
      const restored = restore();
      const raf = requestAnimationFrame(() => { if (!restored && ctxSize === "full" && chunks.length > 0) { goToNextChunk(mv.b); setCur(0); } });
      return () => { remember(); cancelAnimationFrame(raf); mv.destroy(); mergeRef.current = null; };
    }

    if (mode === "inline") {
      const v = new EditorView({
        parent: el,
        state: EditorState.create({
          doc: built.mod,
          extensions: [
            ...base, lineNumbers({ formatNumber: (n) => built.modNums[n - 1] ?? String(n) }),
            unifiedMergeView({ original: built.orig, mergeControls: false, highlightChanges: true, gutter: true, collapseUnchanged: collapse, diffConfig: { override: () => built.exact } }),
          ],
        }),
      });
      viewRef.current = v;
      const chunks = getChunks(v.state)?.chunks ?? [];
      setTotal(chunks.length);
      setMarks(marksFromChunks(chunks, getOriginalDoc(v.state), v.state.doc, true));
      const restored = restore();
      const raf = requestAnimationFrame(() => { if (!restored && ctxSize === "full" && chunks.length > 0) v.dispatch({ effects: EditorView.scrollIntoView(chunks[0].fromB, { y: "start", yMargin: 80 }) }); });
      return () => { remember(); cancelAnimationFrame(raf); v.destroy(); viewRef.current = null; };
    }

    const decos = (state: EditorState): DecorationSet => {
      const b = new RangeSetBuilder<Decoration>();
      const sel = state.field(selField);
      for (let n = 1; n <= state.doc.lines; n++) {
        const r = built.refs[n - 1];
        const h = diff.hunks[r.hunk];
        const ln = state.doc.line(n);
        const pos = ln.from;
        if (r.idx < 0) {
          b.add(pos, pos, Decoration.line({ class: "cm-d-hunk" }));
          if (editable && propsRef.current.onHunkAction) {
            const btns: { label: string; action: HunkAction }[] =
              context === "unstaged"
                ? [{ label: tx("Stage Hunk"), action: "stage" }, { label: tx("Discard Hunk"), action: "discard" }]
                : [{ label: tx("Unstage Hunk"), action: "unstage" }];
            b.add(ln.to, ln.to, Decoration.widget({ widget: new HunkBtns(r.hunk, btns, (hi, a) => propsRef.current.onHunkAction?.(hi, a)), side: 1 }));
          }
        } else {
          const dl = h.lines[r.idx];
          const k = dl.kind;
          const cls = (k === "add" ? "cm-d-add" : k === "del" ? "cm-d-del" : "") + (sel.has(n) ? " cm-d-sel" : "");
          if (cls.trim()) b.add(pos, pos, Decoration.line({ class: cls }));
          if (wordDiff && dl.words && k !== "ctx") {
            let off = pos + 1;
            const wcls = k === "add" ? "cm-w-add" : "cm-w-del";
            for (const w of dl.words) {
              const to = Math.min(off + w.text.length, ln.to);
              if (w.changed && to > off) b.add(off, to, Decoration.mark({ class: wcls }));
              off += w.text.length;
              if (off >= ln.to) break;
            }
          }
        }
      }
      return b.finish();
    };
    const decoField = StateField.define<DecorationSet>({
      create: (s) => decos(s),
      update: (_v, tr) => decos(tr.state),
      provide: (f) => EditorView.decorations.from(f),
    });
    const numGutter = gutter({
      class: "cm-numgutter",
      lineMarker(view, line) {
        return new TextMarker(built.nums[view.state.doc.lineAt(line.from).number - 1] ?? "");
      },
    });
    const pickGutter = gutter({
      class: "cm-pickgutter",
      lineMarker(view, line) {
        const n = view.state.doc.lineAt(line.from).number;
        const r = built.refs[n - 1];
        if (!editable || r.idx < 0) return null;
        if (diff.hunks[r.hunk].lines[r.idx].kind === "ctx") return null;
        return new PickMarker(view.state.field(selField).has(n));
      },
      lineMarkerChange: (u) => u.transactions.some((tr) => tr.effects.some((e) => e.is(toggleSel) || e.is(clearSel))),
      domEventHandlers: {
        mousedown(view, line) {
          const n = view.state.doc.lineAt(line.from).number;
          const r = built.refs[n - 1];
          if (r.idx < 0 || diff.hunks[r.hunk].lines[r.idx].kind === "ctx") return false;
          if (selHunk.current !== null && selHunk.current !== r.hunk) view.dispatch({ effects: clearSel.of(null) });
          selHunk.current = r.hunk;
          view.dispatch({ effects: toggleSel.of(n) });
          const size = view.state.field(selField).size;
          if (size === 0) selHunk.current = null;
          setSelCount(size);
          return true;
        },
      },
    });
    const view = new EditorView({
      parent: el,
      state: EditorState.create({
        doc: built.text,
        extensions: [selField, decoField, pickGutter, numGutter, ...base],
      }),
    });
    viewRef.current = view;
    // mapa de cambios: tramos seguidos de líneas añadidas / borradas, en su posición dentro del texto completo
    const nLines = Math.max(1, built.refs.length);
    const runs: Mark[] = [];
    let first = -1;
    let open: { start: number; kind: "add" | "del" } | null = null;
    const close = (end: number) => {
      if (open) runs.push({ top: open.start / nLines, height: (end - open.start) / nLines, kind: open.kind });
      open = null;
    };
    built.refs.forEach((r, n) => {
      const k = r.idx < 0 ? null : diff.hunks[r.hunk].lines[r.idx].kind;
      const kind = k === "add" ? "add" : k === "del" ? "del" : null;
      if (!kind || (open && open.kind !== kind)) close(n);
      if (kind && !open) { open = { start: n, kind }; if (first < 0) first = n; }
    });
    close(built.refs.length);
    setMarks(runs);
    const restored = restore();
    const raf = requestAnimationFrame(() => {
      if (!restored && ctxSize === "full" && first > 0) view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(first + 1).from, { y: "start", yMargin: 80 }) });
    });
    return () => { remember(); cancelAnimationFrame(raf); view.destroy(); viewRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diff, mode, built, context, editable, wordDiff, dark, body, showImage, ctxSize]);

  const jump = (dir: 1 | -1) => {
    if (mode === "split" || mode === "inline") {
      const v = mode === "split" ? mergeRef.current?.b : viewRef.current;
      if (!v) return;
      (dir === 1 ? goToNextChunk : goToPreviousChunk)(v);
      setCur((c) => Math.max(0, Math.min(Math.max(total - 1, 0), c + dir)));
      return;
    }
    const v = viewRef.current;
    if (!v) return;
    const next = Math.max(0, Math.min(total - 1, cur + dir));
    const ln = hunkStarts.current[next];
    if (!ln) return;
    v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.line(ln).from, { y: "start", yMargin: 4 }) });
    setCur(next);
  };

  // Selección de texto con el ratón (vistas Hunk, Split e Inline): se traduce a líneas enteras y/o partes de línea del hunk
  useEffect(() => {
    if (!editable || body !== "diff") { setPick(null); return; }
    let raf = 0;
    type Src = { view: EditorView; refs: (LineRef | null)[]; prefix: number };
    const sources = (): Src[] => {
      if (mode === "hunk") return viewRef.current ? [{ view: viewRef.current, refs: built.refs, prefix: 1 }] : [];
      if (mode === "split") return mergeRef.current ? [{ view: mergeRef.current.a, refs: built.origRefs, prefix: 0 }, { view: mergeRef.current.b, refs: built.modRefs, prefix: 0 }] : [];
      return viewRef.current ? [{ view: viewRef.current, refs: built.modRefs, prefix: 0 }] : [];
    };
    // pareja de una línea (la k-ésima borrada con la k-ésima añadida de su bloque de cambios)
    const partnerOf = (hunk: number, idx: number): number => {
      const ls = diff.hunks[hunk].lines;
      let s0 = idx; while (s0 > 0 && ls[s0 - 1].kind !== "ctx") s0--;
      let e0 = idx; while (e0 + 1 < ls.length && ls[e0 + 1].kind !== "ctx") e0++;
      const dels: number[] = []; const adds: number[] = [];
      for (let i = s0; i <= e0; i++) (ls[i].kind === "del" ? dels : adds).push(i);
      const k = ls[idx].kind === "del" ? dels.indexOf(idx) : adds.indexOf(idx);
      const other = ls[idx].kind === "del" ? adds : dels;
      return other[k] ?? -1;
    };
    const calc = () => {
      const s = window.getSelection();
      if (!s || s.rangeCount === 0 || s.isCollapsed) { setPick(null); return; }
      const r = s.getRangeAt(0);
      const src = sources().find((x) => x.view.contentDOM.contains(r.startContainer) && x.view.contentDOM.contains(r.endContainer));
      if (!src) { setPick(null); return; }
      const v = src.view;
      let a: number; let b: number;
      try { a = v.posAtDOM(r.startContainer, r.startOffset); b = v.posAtDOM(r.endContainer, r.endOffset); } catch { setPick(null); return; }
      if (b < a) [a, b] = [b, a];
      const doc = v.state.doc;
      const l1 = doc.lineAt(a).number;
      const l2 = doc.lineAt(b).number;
      let hunk = -1;
      const sels: TextSel[] = [];
      for (let ln = l1; ln <= l2; ln++) {
        const ref = src.refs[ln - 1];
        if (!ref || ref.idx < 0) continue;
        if (diff.hunks[ref.hunk].lines[ref.idx].kind === "ctx") continue;
        if (hunk < 0) hunk = ref.hunk; else if (ref.hunk !== hunk) break;
        const line = doc.line(ln);
        const cs = line.from + src.prefix; // en la vista Hunk el primer carácter es el signo +/-
        const text = line.text.slice(src.prefix);
        const from = Math.max(a, cs) - cs;
        const to = Math.min(b, line.to) - cs;
        if (text.length === 0) { if (src.prefix ? (a <= line.to && b >= line.from + 1) : ln < l2) sels.push({ index: ref.idx }); continue; }
        if (to <= from) continue;
        if (from <= 0 && to >= text.length) sels.push({ index: ref.idx });
        else sels.push({ index: ref.idx, from: Array.from(text.slice(0, from)).length, to: Array.from(text.slice(0, to)).length });
      }
      // En Split/Inline, una línea modificada se ve como pareja (antes | después): al elegirla entera se incluye su otro lado
      if (mode !== "hunk" && hunk >= 0) {
        for (const x of [...sels]) {
          if (x.from !== undefined) continue;
          const o = partnerOf(hunk, x.index);
          if (o >= 0 && !sels.some((y) => y.index === o)) sels.push({ index: o });
        }
      }
      setPick(sels.length > 0 ? { hunk, sels } : null);
    };
    const onChange = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(calc); };
    document.addEventListener("selectionchange", onChange);
    return () => { document.removeEventListener("selectionchange", onChange); cancelAnimationFrame(raf); };
  }, [editable, body, mode, built, diff]);

  const doSelection = (action: "stage" | "unstage") => {
    if (!pick) return;
    const p = pick;
    window.getSelection()?.removeAllRanges();
    setPick(null);
    props.onSelectionAction?.(p.hunk, p.sels, action);
  };

  const doLines = (action: "stage" | "unstage") => {
    const v = viewRef.current;
    if (!v || selHunk.current === null) return;
    const hi = selHunk.current;
    const idx = [...v.state.field(selField)].map((n) => built.refs[n - 1].idx).filter((i) => i >= 0).sort((a, b) => a - b);
    v.dispatch({ effects: clearSel.of(null) });
    selHunk.current = null;
    setSelCount(0);
    props.onLinesAction?.(hi, idx, action);
  };

  /* ---- ver archivo / editar ---- */
  const viewRev = context === "unstaged" ? "WORKTREE" : context === "staged" ? "INDEX" : revs?.new ?? rev ?? "HEAD";
  const loadFile = useCallback(async (kind: "file" | "edit") => {
    setFileText(null);
    setBody(kind);
    setDirty(false);
    try {
      const t = kind === "edit"
        ? await run<string>("read_file", { path: diff.path })
        : await run<string>("show_file", { rev: viewRev, path: diff.path });
      setFileText(t);
    } catch {
      setBody("diff");
    }
  }, [run, diff.path, viewRev]);

  const save = useCallback(async (content: string) => {
    try {
      await run("write_file", { path: diff.path, content });
      setDirty(false);
      useRepoStore.getState().toast(tx("Guardado"), "info");
    } catch { /* toast ya mostrado */ }
  }, [run, diff.path]);

  const closeBody = async () => {
    if (body === "edit" && dirty) {
      const ok = await useRepoStore.getState().confirm({ title: tx("Cambios sin guardar"), message: tx("Se perderán las ediciones del archivo."), confirmLabel: tx("Descartar ediciones"), danger: true });
      if (!ok) return;
    }
    setBody("diff");
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (useRepoStore.getState().dialog) return;
      if (body !== "diff") { e.stopPropagation(); void closeBody(); }
      else if (onClose) { e.stopPropagation(); onClose(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const imageRevs = useMemo(() => {
    const added = diff.status.startsWith("A") || diff.status.startsWith("?");
    const removed = diff.status.startsWith("D");
    let o: string | null; let n: string | null;
    if (revs) { o = revs.old; n = revs.new; }
    else if (context === "unstaged") { o = "INDEX"; n = "WORKTREE"; }
    else if (context === "staged") { o = "HEAD"; n = "INDEX"; }
    else { o = rev ? `${rev}^` : null; n = rev ?? null; }
    return { oldRev: added ? null : o, newRev: removed ? null : n, oldPath: diff.oldPath ?? diff.path, newPath: diff.path };
  }, [diff, revs, context, rev]);

  const tbtn = "flex items-center gap-1 rounded px-1.5 py-0.5 text-gray-400 hover:bg-elev hover:text-amber disabled:opacity-40";
  const canEdit = editable && !diff.status.startsWith("D") && !isImage(diff.path);
  const canView = !diff.status.startsWith("D") && !isImage(diff.path) || (diff.path.toLowerCase().endsWith(".svg"));

  return (
    <div className="flex h-full min-h-0 flex-col bg-app">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-2 py-1 text-xs">
        <span className="min-w-0 max-w-[40%] truncate font-mono text-gray-300" title={diff.path}>{diff.path}</span>
        <span className="text-git-added">+{diff.additions}</span>
        <span className="text-git-deleted">-{diff.deletions}</span>
        <span className="flex-1" />
        {selCount > 0 && editable && body === "diff" && mode === "hunk" && (
          <button className="rounded bg-amber px-2 py-0.5 font-medium text-onacc hover:bg-amber-hover" onClick={() => doLines(context === "staged" ? "unstage" : "stage")}>
            {context === "staged" ? tx("Unstage") : tx("Stage")} {tx("Selected Lines (")}{selCount})
          </button>
        )}
        {pick && editable && body === "diff" && props.onSelectionAction && (
          <button className="rounded bg-amber px-2 py-0.5 font-medium text-onacc hover:bg-amber-hover" onMouseDown={(e) => e.preventDefault()}
            title={tx("Solo se incluye el texto que has seleccionado, aunque sea parte de una línea")}
            onClick={() => doSelection(context === "staged" ? "unstage" : "stage")}>
            {context === "staged" ? tx("Unstage Selection") : tx("Stage Selection")}
          </button>
        )}
        {body === "edit" && (
          <button disabled={!dirty} onClick={() => void save(docGetter.current?.() ?? "")}
            className="flex items-center gap-1 rounded bg-amber px-2 py-0.5 font-medium text-onacc hover:bg-amber-hover disabled:opacity-40" title="⌘S">
            <Save size={12} /> {tx("Guardar")}{dirty ? " *" : ""}
          </button>
        )}
        {body === "diff" && !showImage && (
          <>
            <label className="flex cursor-pointer items-center gap-1 text-gray-400">
              <input type="checkbox" className="accent-amber" checked={ignoreWhitespace} onChange={(e) => prefs.set({ ignoreWhitespace: e.target.checked })} />
              {tx("Whitespace")}
            </label>
            <label className="flex cursor-pointer items-center gap-1 text-gray-400" title={tx("Resalta las palabras cambiadas (vista Hunk)")}>
              <input type="checkbox" className="accent-amber" checked={wordDiff} onChange={(e) => prefs.set({ wordDiff: e.target.checked })} />
              {tx("Word diff")}
            </label>
            <select value={String(ctxSize)} onChange={(e) => prefs.set({ context: (e.target.value === "full" ? "full" : Number(e.target.value)) as ContextSize })}
              className="rounded border border-line bg-app px-1 py-0.5 text-gray-300" title={tx("Líneas de contexto")}>
              {CONTEXTS.map((c) => <option key={c.v} value={String(c.v)}>{c.l}</option>)}
            </select>
            <button title={tx("Buscar en el archivo (Ctrl+F con el ratón encima)")} className={tbtn} onClick={() => openViewerSearch(host.current)}><Search size={13} /></button>
            <button title={tx("Cambio anterior")} className={tbtn} onClick={() => jump(-1)}><ChevronUp size={14} /></button>
            <button title={tx("Cambio siguiente")} className={tbtn} onClick={() => jump(1)}><ChevronDown size={14} /></button>
            <span className="text-gray-500">{total > 0 ? `${Math.min(cur + 1, total)}/${total}` : "0/0"}</span>
            <div className="flex overflow-hidden rounded border border-line">
              {([["hunk", "Hunk", Text], ["inline", "Inline", Rows2], ["split", "Split", Columns2]] as [DiffMode, string, typeof Text][]).map(([m, l, Icon]) => (
                <button key={m} onClick={() => prefs.set({ mode: m })} title={l}
                  className={`flex items-center gap-1 px-2 py-0.5 ${mode === m ? "bg-elev text-amber" : "text-gray-400"}`}><Icon size={12} />{l}</button>
              ))}
            </div>
          </>
        )}
        {diff.path.toLowerCase().endsWith(".svg") && body === "diff" && (
          <button className={tbtn} onClick={() => setSvgText((v) => !v)}>{svgText ? tx("Imagen") : tx("Texto")}</button>
        )}
        {body === "diff" && canView && <button className={tbtn} onClick={() => void loadFile("file")}><Eye size={12} /> {tx("View file")}</button>}
        {body === "diff" && canEdit && <button className={tbtn} onClick={() => void loadFile("edit")}><Pencil size={12} /> {tx("Edit")}</button>}
        {body !== "diff" && <button className={tbtn} onClick={() => void closeBody()}>{tx("Volver al diff")}</button>}
        {onClose && <button title={tx("Cerrar (Esc)")} className={tbtn} onClick={onClose}><X size={13} /></button>}
      </div>
      {body !== "diff" ? (
        fileText === null ? <DiffSkeleton /> : (
          <div data-edit-host className="flex min-h-0 flex-1 flex-col">
            <CodeView path={diff.path} text={fileText} editable={body === "edit"} onSave={(c) => void save(c)}
              onDirty={(d) => setDirty(d)} getDoc={docGetter} />
          </div>
        )
      ) : showImage ? (
        <div className="min-h-0 flex-1"><ImageDiff revs={imageRevs} /></div>
      ) : diff.binary ? (
        <EmptyState art="diff" title={tx("Archivo binario")} hint={tx("Sin vista de diff para este tipo de archivo.")} />
      ) : diff.hunks.length === 0 ? (
        <EmptyState art="diff" title={tx("Sin cambios que mostrar")} />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div ref={host} className="hscroll-host min-h-0 min-w-0 flex-1 overflow-auto" />
            <HBar barRef={hbar} />
          </div>
          <ChangeMap marks={marks} getScroller={getScroller} />
        </div>
      )}
    </div>
  );
}
