import { keymap, EditorView } from "@codemirror/view";
import { search, searchKeymap, openSearchPanel } from "@codemirror/search";

/** Buscador propio de cada visor de código (panel de CodeMirror arriba del editor; Intro/Mayús+Intro recorren, Esc cierra). */
export const viewerSearch = [search({ top: true }), keymap.of(searchKeymap)];

/** Abre el buscador del editor bajo el ratón dentro de `root` (si no hay ninguno, el último, que en Split es el lado nuevo). */
export function openViewerSearch(root: ParentNode | null): boolean {
  if (!root) return false;
  const eds = Array.from(root.querySelectorAll<HTMLElement>(".cm-editor"));
  const el = eds.find((e) => e.matches(":hover")) ?? eds[eds.length - 1];
  const view = el ? EditorView.findFromDOM(el) : null;
  if (!view) return false;
  openSearchPanel(view);
  return true;
}

/** Ctrl/Cmd+F: si el ratón está sobre un visor de código se busca ahí; si no, devuelve false y manda el buscador de commits. */
export function tryOpenViewerSearch(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (t?.closest(".cm-panels")) return true; // ya estás en el buscador de un visor: lo gestiona CodeMirror
  const host = document.querySelector<HTMLElement>(".hscroll-host:hover");
  if (!host) return false;
  e.preventDefault();
  return openViewerSearch(host);
}
