import { useEffect, useState } from "react";
import { EditorView } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import { syntaxHighlighting, HighlightStyle, StreamLanguage } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { javascript } from "@codemirror/lang-javascript";
import { rust } from "@codemirror/lang-rust";
import { python } from "@codemirror/lang-python";
import { json } from "@codemirror/lang-json";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { markdown } from "@codemirror/lang-markdown";
import { sql } from "@codemirror/lang-sql";
import { java } from "@codemirror/lang-java";
import { cv, laneVar } from "../../lib/themes";

/** ¿El tema real (claro/oscuro) aplicado ahora mismo es oscuro? */
export function isDarkNow(): boolean {
  const root = document.documentElement;
  const cs = root.style.colorScheme || getComputedStyle(root).colorScheme;
  return !cs.includes("light");
}

/** Hook: devuelve el flag dark y se actualiza al cambiar el tema (data-theme / color-scheme). */
export function useEditorDark(): boolean {
  const [dark, setDark] = useState(isDarkNow);
  useEffect(() => {
    const mo = new MutationObserver(() => setDark(isDarkNow()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style", "class"] });
    return () => mo.disconnect();
  }, []);
  return dark;
}

/* Colores del diff derivados del tema elegido: el verde/rojo del tema mezclado con su fondo (bloques sólidos, valen en oscuro y en claro) */
const tint = (name: "git-added" | "git-deleted", pct: number) => `color-mix(in srgb, ${cv(name)} ${pct}%, ${cv("app")})`;
const GK_ADD = tint("git-added", 22);
const GK_DEL = tint("git-deleted", 22);
const GK_ADD_GUTTER = tint("git-added", 32);
const GK_DEL_GUTTER = tint("git-deleted", 32);
const GK_ADD_WORD = tint("git-added", 42);
const GK_DEL_WORD = tint("git-deleted", 42);

/** Tema CodeMirror basado en las variables CSS del tema; `dark` sigue al tema real. */
export function graphiteTheme(dark: boolean): Extension {
  return EditorView.theme(
    {
      "&": { backgroundColor: cv("app"), color: cv("text"), fontSize: "13.5px", height: "100%" },
      ".cm-scroller": {
        fontFamily: '"JetBrains Mono","Fira Code",ui-monospace,monospace',
        fontVariantLigatures: "contextual",
        lineHeight: "1.55",
      },
      ".cm-content": { caretColor: cv("accent") },
      ".cm-cursor": { borderLeftColor: cv("accent") },
      "&.cm-focused": { outline: "none" },
            ".cm-activeLine": { backgroundColor: cv("accent", 0.06) },
      ".cm-activeLineGutter": { backgroundColor: cv("accent", 0.1) },
      ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: cv("accent", 0.22) + " !important" },
      /* Diff: bloques de color SÓLIDO (sin degradados, rayas ni franjas por palabra) */
      ".cm-changedLine, .cm-insertedLine, .cm-inlineChangedLine": { backgroundColor: GK_ADD + " !important" },
      ".cm-deletedChunk, .cm-deletedLine": { backgroundColor: GK_DEL + " !important" },
      "&.cm-merge-a .cm-changedLine, &.cm-merge-a .cm-deletedLine": { backgroundColor: GK_DEL + " !important" },
      "&.cm-merge-b .cm-changedLine, &.cm-merge-b .cm-insertedLine": { backgroundColor: GK_ADD + " !important" },
      ".cm-changedText, .cm-deletedText, .cm-deletedChunk .cm-deletedText": { background: "none !important", backgroundColor: "transparent !important" },
      ".cm-changedLineGutter, .cm-deletedLineGutter, .cm-insertedLineGutter, .cm-inlineChangedLineGutter": { background: "transparent !important" },
      "&.cm-merge-a .cm-gutterElement.cm-changedLineGutter, &.cm-merge-a .cm-gutterElement.cm-deletedLineGutter": { backgroundColor: GK_DEL_GUTTER + " !important", color: cv("text") },
      "&.cm-merge-b .cm-gutterElement.cm-changedLineGutter, &.cm-merge-b .cm-gutterElement.cm-insertedLineGutter": { backgroundColor: GK_ADD_GUTTER + " !important", color: cv("text") },
      ".cm-mergeView": { width: "100%" },
      ".cm-mergeViewEditors": { width: "100%" },
      ".cm-mergeViewEditor": { minWidth: "0" },
      ".cm-mergeSpacer": { background: "repeating-linear-gradient(135deg, transparent 0 5px, rgb(var(--c-text) / .08) 5px 6px)" },
      ".cm-gutters": { backgroundColor: cv("panel"), color: cv("gray-400"), border: "none", borderRight: `1px solid ${cv("line")}`, minWidth: "56px" },
      ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 8px", minWidth: "44px" },
      ".cm-collapsedLines": { backgroundColor: cv("elev"), color: cv("gray-400") },
      ".cm-d-add": { backgroundColor: GK_ADD },
      ".cm-d-del": { backgroundColor: GK_DEL },
      ".cm-w-add": { backgroundColor: GK_ADD_WORD, borderRadius: "2px" },
      ".cm-w-del": { backgroundColor: GK_DEL_WORD, borderRadius: "2px" },
      ".cm-d-hunk": { backgroundColor: cv("elev"), color: cv("accent"), borderTop: `1px solid ${cv("line")}` },
      ".cm-d-sel": { boxShadow: `inset 2px 0 0 ${cv("accent")}` },
      ".cm-d-cur": { outline: `1px solid ${cv("accent", 0.5)}`, outlineOffset: "-1px" },
      ".cm-ln": { minWidth: "34px", textAlign: "right", padding: "0 6px", fontSize: "11.5px" },
      ".cm-pick": { cursor: "pointer", width: "14px", textAlign: "center", color: cv("gray-500") },
      ".cm-pick.on": { color: cv("accent") },
      ".cm-hunk-btns button": {
        marginLeft: "6px", padding: "0 6px", border: `1px solid ${cv("line")}`, borderRadius: "4px",
        background: cv("panel"), color: cv("text"), fontSize: "11px", cursor: "pointer",
      },
      ".cm-hunk-btns button:hover": { borderColor: cv("accent"), color: cv("accent") },
      ".cm-panels": { backgroundColor: cv("panel"), color: cv("text"), borderColor: cv("line") },
      ".cm-panels.cm-panels-top": { borderBottom: `1px solid ${cv("line")}` },
      ".cm-search": { fontSize: "12px", padding: "4px 28px 4px 8px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px" },
      ".cm-search input, .cm-search button": { fontSize: "12px", margin: "0" },
      ".cm-search input.cm-textfield": { backgroundColor: cv("app"), color: cv("text"), border: `1px solid ${cv("line")}`, borderRadius: "4px", padding: "2px 6px" },
      ".cm-search input.cm-textfield:focus": { outline: "none", borderColor: cv("accent") },
      ".cm-search button.cm-button": { backgroundColor: cv("elev"), backgroundImage: "none", color: cv("text"), border: `1px solid ${cv("line")}`, borderRadius: "4px", padding: "2px 8px", cursor: "pointer" },
      ".cm-search button.cm-button:hover": { borderColor: cv("accent"), color: cv("accent") },
      ".cm-search label": { color: cv("gray-400"), display: "inline-flex", alignItems: "center", gap: "3px" },
      ".cm-search [name=close]": { color: cv("gray-400"), right: "6px", top: "4px" },
      ".cm-searchMatch": { backgroundColor: cv("accent", 0.28), outline: `1px solid ${cv("accent", 0.5)}` },
      ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: cv("accent", 0.55) },
      ".cm-hunk-btns": { float: "right" },
    },
    { dark },
  );
}

const hl = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: cv("accent") },
  { tag: [t.string, t.special(t.string)], color: cv("git-added") },
  { tag: [t.number, t.bool, t.null], color: laneVar(3) },
  { tag: [t.comment, t.lineComment, t.blockComment], color: cv("gray-500"), fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.propertyName], color: cv("git-renamed") },
  { tag: [t.typeName, t.className, t.tagName], color: cv("git-modified") },
  { tag: [t.definition(t.variableName)], color: cv("text") },
  { tag: [t.operator, t.punctuation], color: cv("gray-400") },
  { tag: [t.attributeName, t.labelName], color: laneVar(5) },
  { tag: [t.regexp, t.escape], color: laneVar(6) },
  { tag: [t.variableName, t.name], color: cv("text") },
  { tag: [t.heading], color: cv("accent"), fontWeight: "bold" },
  { tag: [t.link, t.url], color: cv("git-renamed"), textDecoration: "underline" },
  { tag: [t.invalid], color: cv("git-deleted") },
]);
export const graphiteHighlight: Extension = syntaxHighlighting(hl);

export function langFor(path: string): Extension {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "js": case "jsx": case "mjs": case "cjs": return javascript({ jsx: true });
    case "ts": case "tsx": return javascript({ jsx: true, typescript: true });
    case "rs": return rust();
    case "py": return python();
    case "json": return json();
    case "html": case "htm": case "vue": case "svg": return html();
    case "css": case "scss": return css();
    case "md": case "markdown": return markdown();
    case "sql": return sql();
    case "java": return java();
    default: return StreamLanguage.define({ token: (s) => { s.skipToEnd(); return null; } });
  }
}
