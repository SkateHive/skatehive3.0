/**
 * Tone fields for the video loader. Inks: 0 primary, 1 cream, 2 red, 3 black.
 * Ported from the "Video Loader Lab" study.
 */
import type { Frame } from "./engine";
import { prefersReducedMotion } from "./engine";

const fract = (v: number) => v - Math.floor(v);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => (v < 0.5 ? 4 * v ** 3 : 1 - (-2 * v + 2) ** 3 / 2);
const hash = (x: number, y: number) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);

/** Sparse shimmer that holds the video's shape while nothing has arrived. */
export const skeletonField = (): Frame => (t) => (x, y) =>
  0.045 + 0.13 * (0.5 + 0.5 * Math.sin(x * 0.22 + t * 1.4 + Math.sin(y * 0.19 + t * 0.8) * 2));

/** Thin bar that follows the real buffered fraction. */
export const bufferField =
  (getBuffered: () => number): Frame =>
  (_t, cols) => {
    const b = clamp01(getBuffered());
    return (x) => {
      const u = (x + 0.5) / cols;
      return u < b ? 1 : u < b + 0.06 ? 0.5 : 0.1;
    };
  };

/* ---------- Skatehive logo, rasterised from /embed-brand/logo.svg ---------- */

export const LOGO_CELLS = 36;
let logoMask: Float32Array | null = null;
let logoPromise: Promise<Float32Array | null> | null = null;

/**
 * Draw the logo at one cell per logo pixel and read the colours back. The SVG
 * has an opaque black plate, so it samples colour, not alpha: lime letters
 * become primary ink, the wheel cream tones, the plate a porous black.
 */
export function loadLogoMask(src = "/embed-brand/logo.svg"): Promise<Float32Array | null> {
  if (logoMask) return Promise.resolve(logoMask);
  if (logoPromise) return logoPromise;
  logoPromise = new Promise((resolve) => {
    if (typeof Image === "undefined") return resolve(null);
    const image = new Image();
    image.onload = () => {
      try {
        const size = LOGO_CELLS + 8;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const g = canvas.getContext("2d", { willReadFrequently: true });
        if (!g) return resolve(null);
        g.imageSmoothingEnabled = false;
        g.drawImage(image, 0, 0, size, size);
        const px = g.getImageData(4, 4, LOGO_CELLS, LOGO_CELLS).data;
        const mask = new Float32Array(LOGO_CELLS * LOGO_CELLS);
        for (let i = 0; i < mask.length; i++) {
          const r = px[i * 4];
          const gg = px[i * 4 + 1];
          const b = px[i * 4 + 2];
          const max = Math.max(r, gg, b) / 255;
          mask[i] = max < 0.09 ? 30.84 : gg > r * 1.25 && b < 90 ? 1 : 10 + Math.max(0.16, max);
        }
        logoMask = mask;
        resolve(mask);
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
  return logoPromise;
}

/** The logo condenses out of scattered dither, breathes, and takes a diagonal scan. */
export const logoField = (): Frame => (t, cols) => {
  const LOGO = logoMask;
  const N = LOGO_CELLS;
  if (!LOGO) return (x, y) => 0.07 + 0.06 * Math.sin(x * 0.5 + y * 0.3 + t * 2);
  const period = 5.6;
  const p = fract(t / period);
  const k = p < 0.24 ? ease(p / 0.24) : p > 0.94 ? 1 - ease((p - 0.94) / 0.06) : 1;
  const scatter = (1 - k) * (1 - k) * 15;
  const sweep = fract(t / 2.8) * 2.6 - 0.5;
  return (x, y) => {
    let sx = x;
    let sy = y;
    if (scatter > 0.2) {
      sx = Math.round(x + (hash(x, y) - 0.5) * scatter * 2);
      sy = Math.round(y + (hash(y + 17, x + 3) - 0.5) * scatter * 2 + scatter * 0.5);
      if (sx < 0 || sy < 0 || sx >= N || sy >= N) return 0;
    }
    const v = LOGO[sy * N + sx];
    if (!v) return 0;
    const d = (x + y * 0.55) / cols - sweep;
    if (v >= 30) return 30 + (v - 30) * k * k;
    if (d > 0 && d < 0.09) return 11.2;
    if (v >= 10) {
      const g = v - 10;
      const tone = g > 0.8 ? 1 : (0.3 + g * 0.85) * (x > 19 ? 0.72 + 0.28 * Math.sin(t * 7 - x * 0.7) : 1);
      return 10 + tone * (0.3 + 0.7 * k);
    }
    return 0.4 + 0.6 * k;
  };
};

/* ---------- VX1000 viewfinder over the poster ---------- */

const GLYPH: Record<string, string> = {
  "0": "111101101101111", "1": "010110010010111", "2": "111001111100111",
  "3": "111001111001111", "4": "101101111001001", "5": "111100111001111",
  "6": "111100111101111", "7": "111001010010010", "8": "111101111101111",
  "9": "111101111001111", R: "110101110101101", E: "111100110100111",
  C: "111100100100111", B: "110101110101110", U: "101101101101111",
  F: "111100110100100", "%": "101001010100101", ":": "000010000010000",
};

export const VX_COLS = 72;
export const VX_ROWS = 40;

/**
 * Rows that keep cells square for a box of the given size at a fixed column
 * count. The canvas is stretched to the box, so a fixed grid deformed portrait
 * videos; deriving rows from the box's aspect keeps every cell square.
 */
export function squareRows(cols: number, width: number, height: number, fallback: number): number {
  if (!(width > 0) || !(height > 0)) return fallback;
  return Math.min(cols * 3, Math.max(Math.round(cols * 0.42), Math.round((cols * height) / width)));
}

/** Fisheye corners, blinking REC, timecode, battery; BUF shows the real buffer. */
export const viewfinderField = (getBuffered: () => number, rows = VX_ROWS): Frame => {
  const C = VX_COLS;
  const R = rows;
  const base = new Float32Array(C * R);
  const m = new Float32Array(C * R);
  const set = (a: Float32Array, x: number, y: number, v: number) => {
    if (x >= 0 && y >= 0 && x < C && y < R) a[y * C + x] = v;
  };
  const rect = (a: Float32Array, x: number, y: number, w: number, h: number, v: number) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(a, x + i, y + j, v);
  };
  const text = (s: string, x: number, y: number, v: number) => {
    for (const ch of s) {
      const g = GLYPH[ch];
      if (g) for (let i = 0; i < 15; i++) if (g[i] === "1") set(m, x + (i % 3), y + ((i / 3) | 0), v);
      x += 4;
    }
  };
  for (let y = 0; y < R; y++)
    for (let x = 0; x < C; x++) {
      const dx = (x + 0.5 - C / 2) / (C / 2);
      const dy = (y + 0.5 - R / 2) / (R / 2);
      const q = dx * dx + dy * dy;
      base[y * C + x] = q > 1.02 ? 30 + Math.min(1.2, (q - 1.02) * 1.7) : 0;
    }
  (
    [
      [4, 3, 1, 1],
      [C - 5, 3, -1, 1],
      [4, R - 4, 1, -1],
      [C - 5, R - 4, -1, -1],
    ] as const
  ).forEach(([x, y, sx, sy]) => {
    for (let i = 0; i < 7; i++) {
      set(base, x + i * sx, y, 1);
      if (i < 5) set(base, x, y + i * sy, 1);
    }
  });
  for (let i = 2; i < 5; i++) {
    set(base, C / 2 - i, R / 2, 0.9);
    set(base, C / 2 + i, R / 2, 0.9);
    set(base, C / 2, R / 2 - i, 0.9);
    set(base, C / 2, R / 2 + i, 0.9);
  }
  const pad = (n: number) => (n < 10 ? "0" : "") + n;

  return (t) => {
    const reduced = prefersReducedMotion();
    m.set(base);
    rect(m, 7, 6, 19, 7, 30.85);
    if (reduced || fract(t) < 0.56) rect(m, 8, 8, 3, 3, 21);
    text("REC", 13, 7, 1);
    const tc = "0:" + pad(Math.floor(t) % 60) + ":" + pad(Math.floor(fract(t) * 30));
    rect(m, C - 36, 6, 29, 7, 30.85);
    text(tc, C - 35, 7, 11);
    const label = "BUF " + Math.round(clamp01(getBuffered()) * 100) + "%";
    rect(m, 7, R - 13, label.length * 4 + 1, 7, 30.85);
    text(label, 8, R - 12, 1);
    const bx = C - 20;
    const by = R - 12;
    rect(m, bx - 1, by - 1, 14, 7, 30.85);
    rect(m, bx, by, 11, 5, 1);
    rect(m, bx + 1, by + 1, 9, 3, 30.99);
    rect(m, bx + 11, by + 1, 1, 3, 1);
    for (let i = 0; i < 3; i++) if (i < 2 || fract(t * 0.5) < 0.5 || reduced) rect(m, bx + 1 + i * 3, by + 1, 2, 3, 11);
    const ty = Math.floor(fract(t * 0.13) * (R + 8)) - 4;
    const fr = (t * 24) | 0;
    return (x, y) => {
      const v = m[y * C + x];
      if (v) return v;
      return y >= ty && y < ty + 2 ? 0.1 + 0.3 * hash(x + fr * 7, y) : 0;
    };
  };
};

