/**
 * Generador de avatares pixel-art 64×64 al estilo de los iconos de Caesar/CaesarDB/CaesarGit:
 * cara de frente con contorno oscuro, sombreado en 4 tonos, ojos con brillo, mejillas rosas, bigotes
 * y fondo nocturno con chispas. Cada animal es una especificación (`Spec`) que se pinta en un canvas.
 */
type RGB = [number, number, number];
type Pt = [number, number];
const N = 64;

const h2 = (h: string): RGB => { const v = h.replace("#", ""); return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)) as RGB; };
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];
const INK: RGB = [24, 14, 30];
const dark = (c: RGB): RGB => mix(c, INK, 0.68);

type Mask = Uint8Array;
const newMask = (): Mask => new Uint8Array(N * N);
const ell = (cx: number, cy: number, rx: number, ry: number): Mask => {
  const m = newMask();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) m[y * N + x] = 1;
  return m;
};
const poly = (pts: Pt[]): Mask => {
  const m = newMask();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = x + 0.5, py = y + 0.5;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) m[y * N + x] = 1;
  }
  return m;
};
const and = (a: Mask, b: Mask): Mask => a.map((v, i) => (v && b[i] ? 1 : 0)) as Mask;

class Pix {
  d = new Uint8ClampedArray(N * N * 4);
  px(x: number, y: number, c: RGB, a = 1) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    const i = (y * N + x) * 4;
    if (a >= 1 || this.d[i + 3] === 0) { this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = 255; return; }
    for (let k = 0; k < 3; k++) this.d[i + k] = this.d[i + k] * (1 - a) + c[k] * a;
  }
  /** Rellena una máscara con sombreado de 4 tonos (luz arriba-izquierda) y contorno opcional. */
  paint(m: Mask, base: RGB, o: { outline?: RGB | false; shade?: boolean; alpha?: number } = {}) {
    let x0 = N, x1 = -1, y0 = N, y1 = -1;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (m[y * N + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return;
    const out = o.outline === undefined ? dark(base) : o.outline;
    if (out) {
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        if (m[y * N + x]) continue;
        if ((x > 0 && m[y * N + x - 1]) || (x < N - 1 && m[y * N + x + 1]) || (y > 0 && m[(y - 1) * N + x]) || (y < N - 1 && m[(y + 1) * N + x])) this.px(x, y, out);
      }
    }
    const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, rx = (x1 - x0 + 1) / 2, ry = (y1 - y0 + 1) / 2;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!m[y * N + x]) continue;
      let c = base;
      if (o.shade !== false) {
        const l = -(0.45 * ((x + 0.5 - cx) / rx) + 0.85 * ((y + 0.5 - cy) / ry));
        c = l > 0.5 ? mix(base, WHITE, 0.2) : l > 0 ? base : l > -0.45 ? mix(base, BLACK, 0.14) : mix(base, BLACK, 0.3);
      }
      this.px(x, y, c, o.alpha ?? 1);
    }
  }
  rect(x: number, y: number, w: number, h: number, c: RGB, a = 1) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c, a); }
}

/* ------------------------------ especificación ------------------------------ */
type Mark =
  | { t: "blaze"; color: string; w?: number }
  | { t: "cheeks"; color: string; rx?: number; ry?: number; dx?: number; dy?: number }
  | { t: "patch"; color: string }
  | { t: "band"; color: string }
  | { t: "stripes"; color: string }
  | { t: "spots"; color: string }
  | { t: "face"; color: string; rx: number; ry: number; dy?: number }
  | { t: "teeth" }
  | { t: "beak"; color: string }
  | { t: "quills"; color: string }
  | { t: "gills"; color: string }
  | { t: "bigeyes"; ring: string; iris: string }
  | { t: "frogeyes" }
  | { t: "tips"; color: string }
  | { t: "belly"; color: string }
  | { t: "feet"; color: string };

export interface Spec {
  id: string;
  bg: [string, string];
  head: { cy?: number; rx: number; ry: number; color: string };
  ears?: { kind: "tri" | "round" | "long" | "leaf"; off: number; y: number; w: number; h: number; color: string; inner?: string };
  muzzle?: { color: string; rx: number; ry: number; dy?: number };
  eyes?: { gap?: number; dy?: number; r?: number; color?: string; none?: boolean };
  nose?: { color: string; dy?: number; w?: number; h?: number };
  blush?: string | false;
  whiskers?: boolean;
  body?: { cy: number; rx: number; ry: number; color: string };
  marks?: Mark[];
}

const CX = 32;

function render(s: Spec): Pix {
  const p = new Pix();
  const eyeColor = h2(s.eyes?.color ?? "#1b1230");
  const cy = s.head.cy ?? 34;

  // fondo nocturno + chispas
  const top = h2(s.bg[0]), bot = h2(s.bg[1]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) p.px(x, y, mix(top, bot, y / (N - 1)));
  let seed = 0;
  for (const ch of s.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 9; i++) {
    const x = Math.floor(rnd() * 60) + 2, y = Math.floor(rnd() * 56) + 2;
    const c: RGB = rnd() > 0.5 ? [255, 168, 64] : [190, 210, 255];
    p.px(x, y, c);
    if (rnd() > 0.7) { p.px(x - 1, y, c, 0.5); p.px(x + 1, y, c, 0.5); p.px(x, y - 1, c, 0.5); p.px(x, y + 1, c, 0.5); }
  }

  // cuerpo (para los animales «enteros»)
  if (s.body) {
    p.paint(ell(CX, s.body.cy, s.body.rx, s.body.ry), h2(s.body.color));
    const belly = s.marks?.find((m) => m.t === "belly") as Extract<Mark, { t: "belly" }> | undefined;
    if (belly) p.paint(and(ell(CX, s.body.cy + 2, s.body.rx * 0.62, s.body.ry * 0.78), ell(CX, s.body.cy, s.body.rx, s.body.ry)), h2(belly.color), { outline: false });
    const feet = s.marks?.find((m) => m.t === "feet") as Extract<Mark, { t: "feet" }> | undefined;
    if (feet) for (const sg of [-1, 1]) p.paint(ell(CX + sg * 9, s.body.cy + s.body.ry - 1, 5, 3), h2(feet.color));
  }

  // orejas (detrás de la cabeza)
  const e = s.ears;
  const earMasks: Mask[] = [];
  if (e) {
    for (const sg of [-1, 1]) {
      const ex = CX + sg * e.off;
      let m: Mask, im: Mask | null = null;
      if (e.kind === "tri") {
        m = poly([[ex - e.w / 2, e.y + e.h], [ex + e.w / 2, e.y + e.h], [ex + sg * 2, e.y]]);
        im = poly([[ex - e.w / 2 + 2.5, e.y + e.h - 1], [ex + e.w / 2 - 2.5, e.y + e.h - 1], [ex + sg * 1.5, e.y + 4]]);
      } else if (e.kind === "long") {
        m = ell(ex, e.y + e.h / 2, e.w / 2, e.h / 2);
        im = ell(ex, e.y + e.h / 2 + 1, e.w / 2 - 2.2, e.h / 2 - 3);
      } else if (e.kind === "leaf") {
        m = ell(ex, e.y, e.w / 2, e.h / 2);
        im = ell(ex, e.y, e.w / 2 - 2.2, e.h / 2 - 1.6);
      } else {
        m = ell(ex, e.y + e.h / 2, e.w / 2, e.h / 2);
        im = ell(ex, e.y + e.h / 2, e.w / 2 - 2, e.h / 2 - 2);
      }
      p.paint(m, h2(e.color));
      if (im && e.inner) p.paint(im, h2(e.inner), { outline: false });
      earMasks.push(m);
    }
  }
  const tips = s.marks?.find((m) => m.t === "tips") as Extract<Mark, { t: "tips" }> | undefined;
  if (tips && e) for (const m of earMasks) p.paint(and(m, ell(CX, 0, 64, e.y + 8)), h2(tips.color), { outline: false, shade: false });

  // púas / branquias / cuernos antes de la cabeza
  const quills = s.marks?.find((m) => m.t === "quills") as Extract<Mark, { t: "quills" }> | undefined;
  if (quills) {
    const q = h2(quills.color);
    const m = ell(CX, cy - 4, s.head.rx + 6, s.head.ry + 3);
    p.paint(m, q);
    for (let i = -5; i <= 5; i++) p.px(CX + i * 5, cy - s.head.ry - 5 + Math.abs(i) * 1.5, dark(q));
  }
  const gills = s.marks?.find((m) => m.t === "gills") as Extract<Mark, { t: "gills" }> | undefined;
  if (gills) {
    const g = h2(gills.color);
    for (const sg of [-1, 1]) for (let k = 0; k < 3; k++) {
      const bx = CX + sg * (s.head.rx - 1), by = cy - 8 + k * 6;
      p.paint(poly([[bx, by - 2], [bx + sg * 12, by - 5 + k * 1], [bx, by + 3]]), g);
    }
  }

  // cabeza
  const headM = ell(CX, cy, s.head.rx, s.head.ry);
  p.paint(headM, h2(s.head.color));

  const marks = s.marks ?? [];
  for (const mk of marks) {
    if (mk.t === "blaze") p.paint(and(poly([[CX - (mk.w ?? 3), cy - s.head.ry], [CX + (mk.w ?? 3), cy - s.head.ry], [CX + 1.5, cy + 8], [CX - 1.5, cy + 8]]), headM), h2(mk.color), { outline: false });
    else if (mk.t === "face") p.paint(and(ell(CX, cy + (mk.dy ?? 4), mk.rx, mk.ry), headM), h2(mk.color), { outline: false });
    else if (mk.t === "cheeks") for (const sg of [-1, 1]) p.paint(and(ell(CX + sg * (mk.dx ?? 11), cy + (mk.dy ?? 8), mk.rx ?? 11, mk.ry ?? 8), headM), h2(mk.color), { outline: false });
    else if (mk.t === "patch") for (const sg of [-1, 1]) p.paint(and(ell(CX + sg * 9, cy - 1, 6, 7.5), headM), h2(mk.color), { outline: false, shade: false });
    else if (mk.t === "band") p.paint(and(poly([[CX - s.head.rx, cy - 7], [CX + s.head.rx, cy - 7], [CX + s.head.rx, cy + 5], [CX, cy + 8], [CX - s.head.rx, cy + 5]]), headM), h2(mk.color), { outline: false, shade: false });
    else if (mk.t === "stripes") {
      const c = h2(mk.color);
      for (const sg of [-1, 1]) {
        for (let k = 0; k < 3; k++) p.rect(CX + sg * (4 + k * 4) - (sg > 0 ? 0 : 1), cy - s.head.ry + 1 + (k === 1 ? 0 : 1), 2, 6 - (k === 1 ? 0 : 1), c);
        for (let k = 0; k < 2; k++) p.rect(CX + sg * (s.head.rx - 5) - (sg > 0 ? 0 : 3), cy + 4 + k * 5, 4, 2, c);
      }
      p.rect(CX - 1, cy - s.head.ry + 1, 2, 7, c);
    } else if (mk.t === "spots") {
      const c = h2(mk.color);
      for (const [dx, dy] of [[-8, -12], [-3, -14], [4, -13], [9, -10], [-11, -6], [11, -5]] as Pt[]) p.rect(CX + dx, cy + dy, 2, 2, c);
    }
  }

  // hocico
  if (s.muzzle) p.paint(ell(CX, cy + (s.muzzle.dy ?? 9), s.muzzle.rx, s.muzzle.ry), h2(s.muzzle.color), { outline: false });

  // ojos
  const gap = s.eyes?.gap ?? 10, ey = cy + (s.eyes?.dy ?? 0), er = s.eyes?.r ?? 3;
  const bigEyes = marks.find((m) => m.t === "bigeyes") as Extract<Mark, { t: "bigeyes" }> | undefined;
  const frog = marks.some((m) => m.t === "frogeyes");
  if (frog) {
    for (const sg of [-1, 1]) {
      const fx = CX + sg * 12, fy = cy - s.head.ry + 2;
      p.paint(ell(fx, fy, 8, 7.5), h2(s.head.color));
      p.paint(ell(fx, fy + 1, 5.5, 5.5), WHITE, { outline: dark(WHITE) , shade: false });
      p.paint(ell(fx + sg * -0.5, fy + 1.5, 3, 3.5), eyeColor, { outline: false, shade: false });
      p.rect(fx - 2, fy - 1, 2, 2, WHITE);
    }
  } else if (bigEyes) {
    for (const sg of [-1, 1]) {
      const bx = CX + sg * 10;
      p.paint(ell(bx, ey, 7.5, 7.5), h2(bigEyes.ring), { outline: dark(h2(bigEyes.ring)), shade: false });
      p.paint(ell(bx, ey, 5, 5), h2(bigEyes.iris), { outline: false, shade: false });
      p.paint(ell(bx, ey + 0.5, 2.7, 3), eyeColor, { outline: false, shade: false });
      p.rect(bx - 2, ey - 2, 2, 2, WHITE);
    }
  } else if (!s.eyes?.none) {
    for (const sg of [-1, 1]) {
      const ex = CX + sg * gap;
      p.paint(ell(ex, ey, er, er + 1.2), eyeColor, { outline: false, shade: false });
      p.px(ex - 1.5, ey - 2.5, WHITE); p.px(ex - 0.5, ey - 2.5, WHITE); p.px(ex - 1.5, ey - 1.5, WHITE); p.px(ex - 0.5, ey - 1.5, WHITE);
      p.px(ex + 1, ey + 1.5, WHITE, 0.9);
      p.rect(ex - er + 1, ey + er - 0.5, er * 2 - 2, 1, mix(eyeColor, WHITE, 0.28), 0.85);
    }
  }

  // pico
  const beak = marks.find((m) => m.t === "beak") as Extract<Mark, { t: "beak" }> | undefined;
  if (beak) p.paint(poly([[CX - 5, cy + 6], [CX + 5, cy + 6], [CX, cy + 13]]), h2(beak.color));

  // nariz, dientes y boca
  if (s.nose) {
    const ny = cy + (s.nose.dy ?? 7);
    p.paint(ell(CX, ny, s.nose.w ?? 3, s.nose.h ?? 2), h2(s.nose.color), { outline: false });
    p.px(CX - 1, ny - 1, WHITE, 0.55);
    if (!beak) {
      const mc = mix(h2(s.head.color), INK, 0.75);
      for (const [dx, dy] of [[-3, 3], [-2, 4], [-1, 4], [0, 3], [1, 4], [2, 4], [3, 3]] as Pt[]) p.px(CX + dx, ny + dy + Math.ceil((s.nose.h ?? 2) / 2), mc);
      if (marks.some((m) => m.t === "teeth")) p.rect(CX - 2, ny + 6, 4, 3, WHITE);
    }
  } else if (!beak) {
    const mc = mix(h2(s.head.color), INK, 0.75);
    for (let i = -6; i <= 6; i++) p.px(CX + i, cy + 10 + Math.round(Math.abs(i) < 4 ? 0 : -(Math.abs(i) - 3) * 0.6), mc);
  }

  // mejillas y bigotes
  if (s.blush !== false) {
    const bc = h2(s.blush ?? "#ff8fa0");
    for (const sg of [-1, 1]) p.paint(ell(CX + sg * (gap + 7), ey + 6, 4.2, 2.4), bc, { outline: false, shade: false, alpha: 0.85 });
  }
  if (s.whiskers !== false) {
    for (const sg of [-1, 1]) for (let k = 0; k < 3; k++) {
      const x0 = CX + sg * (s.head.rx + 1), y0 = cy + 6 + k * 4;
      for (let i = 0; i < 9; i++) p.px(x0 + sg * i, y0 + Math.round((k - 1) * i * 0.35), WHITE, 0.95);
    }
  }

  // esquinas redondeadas del icono
  const R = 10;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = Math.min(x + 0.5, N - x - 0.5), dy = Math.min(y + 0.5, N - y - 0.5);
    if (dx < R && dy < R && (R - dx) ** 2 + (R - dy) ** 2 > R * R) p.d[(y * N + x) * 4 + 3] = 0;
  }
  return p;
}

const urlCache = new Map<string, string>();
export function renderAnimalUrl(s: Spec): string {
  const hit = urlCache.get(s.id);
  if (hit) return hit;
  const cv = document.createElement("canvas");
  cv.width = N; cv.height = N;
  const ctx = cv.getContext("2d")!;
  const img = ctx.createImageData(N, N);
  img.data.set(render(s).d);
  ctx.putImageData(img, 0, 0);
  const url = cv.toDataURL("image/png");
  urlCache.set(s.id, url);
  return url;
}

/* ------------------------------ los animales ------------------------------ */
const NAVY: [string, string] = ["#1b2a4e", "#0d1530"];
const TEAL: [string, string] = ["#143c4a", "#0a1d2a"];
const PLUM: [string, string] = ["#34214f", "#170f2c"];
const FOREST: [string, string] = ["#173d33", "#0a1f1b"];

export const GEN_SPECS: Spec[] = [
  { id: "cobaya-marron", bg: TEAL, head: { cy: 26, rx: 15, ry: 13, color: "#c4742a" },
    body: { cy: 47, rx: 21, ry: 13, color: "#b5651d" },
    ears: { kind: "round", off: 13, y: 15, w: 8, h: 9, color: "#6b3b17", inner: "#a8664a" },
    muzzle: { color: "#e7b678", rx: 6, ry: 4, dy: 7 }, eyes: { gap: 6.5, dy: -1, r: 2.2 }, nose: { color: "#e88aa0", dy: 5, w: 2.4, h: 1.6 },
    marks: [{ t: "blaze", color: "#fff1dc", w: 2.5 }, { t: "belly", color: "#f1d7a8" }, { t: "feet", color: "#8a4a1c" }] },
  { id: "zorro", bg: PLUM, head: { rx: 21, ry: 17, color: "#e8772e" },
    ears: { kind: "tri", off: 14, y: 7, w: 13, h: 19, color: "#e8772e", inner: "#f6b9a8" },
    muzzle: { color: "#fff3e0", rx: 8, ry: 5.5 }, nose: { color: "#1f1420" }, eyes: { gap: 10 },
    marks: [{ t: "cheeks", color: "#fff3e0", rx: 12, ry: 8, dx: 12, dy: 9 }, { t: "tips", color: "#2a1a1a" }] },
  { id: "panda", bg: FOREST, head: { rx: 23, ry: 18, color: "#f5f3f7" },
    ears: { kind: "round", off: 17, y: 8, w: 13, h: 13, color: "#1f1d26" },
    muzzle: { color: "#ffffff", rx: 8, ry: 5.5 }, nose: { color: "#1f1d26", w: 3.6, h: 2.4 }, eyes: { gap: 10, color: "#0f0d14" },
    marks: [{ t: "patch", color: "#1f1d26" }] },
  { id: "buho", bg: NAVY, head: { rx: 22, ry: 19, color: "#8a5a3a" },
    ears: { kind: "tri", off: 15, y: 8, w: 11, h: 13, color: "#6f4529" },
    eyes: { dy: 1 }, blush: "#ff9a6a",
    marks: [{ t: "face", color: "#dcb98c", rx: 17, ry: 14, dy: 2 }, { t: "bigeyes", ring: "#fff6e0", iris: "#f3b42c" }, { t: "beak", color: "#f08a2c" }] },
  { id: "rana", bg: TEAL, head: { cy: 38, rx: 25, ry: 15, color: "#5fb450" },
    eyes: { none: true }, blush: "#ff9aa6",
    marks: [{ t: "frogeyes" }, { t: "face", color: "#c9ec9a", rx: 18, ry: 8, dy: 6 }] },
  { id: "pinguino", bg: NAVY, head: { rx: 21, ry: 19, color: "#27324f" },
    muzzle: { color: "#f6f3fa", rx: 15, ry: 11, dy: 6 }, eyes: { gap: 8.5, dy: 2 }, blush: "#ff9d7a", whiskers: false,
    marks: [{ t: "beak", color: "#f59a2c" }] },
  { id: "mapache", bg: PLUM, head: { rx: 22, ry: 17, color: "#939aa6" },
    ears: { kind: "round", off: 16, y: 9, w: 11, h: 11, color: "#7e8590", inner: "#3b3541" },
    muzzle: { color: "#f1eef4", rx: 8, ry: 6, dy: 8 }, nose: { color: "#1f1a24" }, eyes: { gap: 9.5, color: "#0f0b14" },
    marks: [{ t: "band", color: "#2d2833" }, { t: "stripes", color: "#6c7380" }] },
  { id: "conejo", bg: PLUM, head: { cy: 38, rx: 20, ry: 16, color: "#f4eff5" },
    ears: { kind: "long", off: 9, y: 2, w: 9, h: 27, color: "#f4eff5", inner: "#f4a9bd" },
    muzzle: { color: "#ffffff", rx: 8, ry: 5, dy: 9 }, nose: { color: "#f08aa4" }, eyes: { gap: 9 }, marks: [{ t: "teeth" }] },
  { id: "hamster", bg: TEAL, head: { rx: 24, ry: 17, color: "#e2a65e" },
    ears: { kind: "round", off: 17, y: 11, w: 9, h: 9, color: "#c98a45", inner: "#f2b3b0" },
    muzzle: { color: "#fff0d6", rx: 8, ry: 5.5 }, nose: { color: "#f08aa4" }, eyes: { gap: 10, r: 2.6 },
    marks: [{ t: "blaze", color: "#b96f2c", w: 3 }, { t: "cheeks", color: "#fff0d6", rx: 11, ry: 8, dx: 12, dy: 9 }] },
  { id: "koala", bg: FOREST, head: { rx: 20, ry: 17, color: "#a0a6b2" },
    ears: { kind: "round", off: 20, y: 10, w: 15, h: 15, color: "#9298a5", inner: "#f1e9f1" },
    muzzle: { color: "#c9ced8", rx: 9, ry: 7, dy: 8 }, nose: { color: "#1f1a24", w: 4.2, h: 5.4, dy: 5 }, eyes: { gap: 9, r: 2.2 }, blush: "#f5a0b0" },
  { id: "tigre", bg: NAVY, head: { rx: 22, ry: 18, color: "#ee8a2b" },
    ears: { kind: "round", off: 16, y: 8, w: 12, h: 12, color: "#ee8a2b", inner: "#fff1dc" },
    muzzle: { color: "#fff5e6", rx: 9, ry: 6 }, nose: { color: "#f08aa4" }, eyes: { gap: 10, color: "#1b1008" },
    marks: [{ t: "stripes", color: "#3a2010" }] },
  { id: "lobo", bg: NAVY, head: { rx: 21, ry: 17, color: "#8d96a6" },
    ears: { kind: "tri", off: 14, y: 5, w: 13, h: 21, color: "#7a8394", inner: "#3a3342" },
    muzzle: { color: "#e6eaf1", rx: 9, ry: 6.5 }, nose: { color: "#1f1a24", w: 3.4 }, eyes: { gap: 9.5, color: "#2b1d08" }, blush: "#c9a0b8",
    marks: [{ t: "cheeks", color: "#e6eaf1", rx: 11, ry: 8, dx: 12, dy: 9 }, { t: "blaze", color: "#5c6577", w: 4 }] },
  { id: "cervatillo", bg: FOREST, head: { cy: 36, rx: 18, ry: 18, color: "#c98a52" },
    ears: { kind: "leaf", off: 21, y: 22, w: 15, h: 8, color: "#c98a52", inner: "#f0c2b0" },
    muzzle: { color: "#f3dcb8", rx: 8, ry: 6, dy: 10 }, nose: { color: "#2a1a18", dy: 8 }, eyes: { gap: 8.5, dy: 0, r: 2.8 },
    marks: [{ t: "spots", color: "#fff1dc" }] },
  { id: "erizo", bg: PLUM, head: { cy: 37, rx: 17, ry: 14, color: "#ecd0a6" },
    muzzle: { color: "#f6e6c8", rx: 8, ry: 6, dy: 7 }, nose: { color: "#2a1a18", dy: 6 }, eyes: { gap: 8, r: 2.6 },
    marks: [{ t: "quills", color: "#5a3a2a" }] },
  { id: "nutria", bg: TEAL, head: { rx: 22, ry: 17, color: "#8a5a3a" },
    ears: { kind: "round", off: 15, y: 11, w: 8, h: 8, color: "#6f4529" },
    muzzle: { color: "#ead4b4", rx: 12, ry: 8, dy: 8 }, nose: { color: "#2a1a18", w: 3.4 }, eyes: { gap: 9.5 } },
  { id: "ajolote", bg: NAVY, head: { cy: 38, rx: 21, ry: 16, color: "#f6aac4" },
    eyes: { gap: 12, r: 2.4 }, blush: "#ff7ea0",
    marks: [{ t: "gills", color: "#ea5a86" }] },
];
