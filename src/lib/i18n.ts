/** Idiomas de la interfaz (los mismos que Caesar y CaesarDB). Cada texto de la interfaz es su propia clave
 *  (tal y como está escrito en el código); cada idioma es un JSON en src/locales/<id>.json con { "texto": "traducción" }.
 *  Si falta una traducción se muestra el texto original. Variables posicionales: tx("Hola {0}", nombre). */
import es from "../locales/es.json";
import enGB from "../locales/en-GB.json";
import de from "../locales/de.json";
import fr from "../locales/fr.json";
import it from "../locales/it.json";

export type Lang = "es" | "en-GB" | "de" | "fr" | "it";

export const LANGS: { id: Lang; name: string }[] = [
  { id: "es", name: "Español" },
  { id: "en-GB", name: "English (UK)" },
  { id: "de", name: "Deutsch" },
  { id: "fr", name: "Français" },
  { id: "it", name: "Italiano" },
];

const DICTS: Record<Lang, Record<string, string>> = { es, "en-GB": enGB, de, fr, it };
const KEY = "caesargit.lang";

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY) as Lang | null;
    if (saved && LANGS.some((l) => l.id === saved)) return saved;
  } catch {
    /* sin almacenamiento */
  }
  const nav = (typeof navigator !== "undefined" ? navigator.language : "es").toLowerCase();
  if (nav.startsWith("es")) return "es";
  if (nav.startsWith("de")) return "de";
  if (nav.startsWith("fr")) return "fr";
  if (nav.startsWith("it")) return "it";
  return "en-GB";
}

const current: Lang = detect();
if (typeof document !== "undefined") document.documentElement.lang = current;

export const getLang = () => current;

/** Cambia el idioma y recarga la interfaz (las pestañas abiertas se reabren solas). */
export function setLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* sin almacenamiento */
  }
  window.location.reload();
}

/** Traduce un texto de la interfaz. `{0}`, `{1}`… se sustituyen por los argumentos. */
export function tx(text: string, ...args: (string | number)[]): string {
  const out = DICTS[current][text] ?? text;
  return args.length ? out.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? "")) : out;
}
