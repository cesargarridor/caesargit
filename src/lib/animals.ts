import cobayaCaesargitUrl from "../assets/animals/cobaya-caesargit.png";
import cobayaBlancaUrl from "../assets/animals/cobaya-blanca.png";
import gatoCaesarUrl from "../assets/animals/gato-caesar.png";
import gatoDbUrl from "../assets/animals/gato-caesardb.png";
import { GEN_SPECS, renderAnimalUrl, type Spec } from "./animalGen";
import podencoUrl from "../assets/animals/podenco.png";
import pastorUrl from "../assets/animals/pastor-aleman.png";

/**
 * Avatares pixel-art por autor (como las fotos de GitKraken, pero con la fauna de Caesar):
 *  - nombre que empieza por «Cesar»  -> cobaya de CaesarGit
 *  - «Daniel»                        -> podenco marrón
 *  - «Ivan»                          -> pastor alemán
 *  - resto                           -> cobaya blanca, gato naranja de Caesar o gato de CaesarDB (según hash)
 */
export interface Animal {
  id: string;
  /** color de fondo del círculo */
  bg: string;
  /** sprite en rejilla (paleta + filas) */
  grid?: { palette: Record<string, string>; rows: string[]; x0?: number; x1?: number };
  /** o imagen ya hecha */
  image?: string;
  /** o animal generado por código (animalGen.ts) */
  gen?: Spec;
}

// Los cuatro primeros usan el arte de los iconos de las apps (sin la ficha «C»); la cobaya blanca es la de CaesarGit en blanco; podenco y pastor alemán están generados con ese mismo estilo.
const COBAYA_BLANCA: Animal = { id: "cobaya-blanca", bg: "#222a2c", image: cobayaBlancaUrl };
const GATO_CAESAR: Animal = { id: "gato-caesar", bg: "#2f2f78", image: gatoCaesarUrl };
const GATO_DB: Animal = { id: "gato-caesardb", bg: "#0b2f6b", image: gatoDbUrl };

const COBAYA_CAESARGIT: Animal = { id: "cobaya-caesargit", bg: "#222a2c", image: cobayaCaesargitUrl };

const PODENCO: Animal = { id: "podenco", bg: "#0e3144", image: podencoUrl };
const PASTOR_ALEMAN: Animal = { id: "pastor-aleman", bg: "#0e3144", image: pastorUrl };

// animales inventados (dibujados por código con el mismo estilo de los iconos)
const fromSpec = (sp: Spec): Animal => ({ id: sp.id, bg: sp.bg[0], gen: sp });
const GENERATED: Animal[] = GEN_SPECS.map(fromSpec);

/** Reparto por hash para el resto de autores (todos menos los que tienen animal asignado por nombre). */
const POOL = [COBAYA_BLANCA, GATO_CAESAR, GATO_DB, ...GENERATED];
export const ANIMALS: Animal[] = [COBAYA_CAESARGIT, COBAYA_BLANCA, GATO_CAESAR, GATO_DB, PODENCO, PASTOR_ALEMAN, ...GENERATED];

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
function hash32(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function animalFor(name: string, email?: string): Animal {
  const n = norm(name) || norm((email ?? "").split("@")[0]);
  if (n.startsWith("cesar")) return COBAYA_CAESARGIT;
  if (n.startsWith("daniel")) return PODENCO;
  if (n.startsWith("ivan")) return PASTOR_ALEMAN;
  if (n.startsWith("jonnathan") || n.startsWith("jonathan")) return COBAYA_BLANCA;
  return POOL[hash32(norm(email || name) || "?") % POOL.length];
}

/** Imagen lista para pintar en un viewBox 0 0 16 16: href + posición/tamaño (se genera una vez por animal). */
export interface Sprite { href: string; x: number; y: number; w: number; h: number }
const cache = new Map<string, Sprite>();

export function spriteOf(a: Animal): Sprite {
  const hit = cache.get(a.id);
  if (hit) return hit;
  let sp: Sprite;
  if (a.gen) {
    sp = { href: renderAnimalUrl(a.gen), x: 0, y: 0, w: 16, h: 16 };
  } else if (a.image || !a.grid) {
    sp = { href: a.image ?? "", x: 0, y: 0, w: 16, h: 16 };
  } else {
    const { rows, palette } = a.grid;
    const x0 = a.grid.x0 ?? 0;
    const x1 = a.grid.x1 ?? Math.max(...rows.map((r) => r.length));
    const w = x1 - x0, h = rows.length;
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d")!;
    rows.forEach((row, y) => {
      for (let x = x0; x < x1; x++) {
        const c = palette[row[x]];
        if (c) { ctx.fillStyle = c; ctx.fillRect(x - x0, y, 1, 1); }
      }
    });
    const s = Math.min(16 / w, 16 / h);
    sp = { href: cv.toDataURL("image/png"), x: (16 - w * s) / 2, y: (16 - h * s) / 2, w: w * s, h: h * s };
  }
  cache.set(a.id, sp);
  return sp;
}
