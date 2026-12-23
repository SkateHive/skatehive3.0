/**
 * Loader effects for videos, ported from the "Feed com loader" lab ("Sortido"
 * mode). Every effect is a dither field (see engine.ts): per cell it returns
 * `ink * 10 + tone`, inks 0 primary, 1 cream, 2 red, 3 black.
 *
 * Shared state `S`: `b` is the progress shown (0..1, from the real buffer),
 * `r` is the reveal (0..1) once the video can play, when the loader turns into
 * the video instead of just vanishing.
 */
import type { Frame } from "./engine";
import { prefersReducedMotion } from "./engine";
import { LOGO_CELLS, getLogoMask } from "./fields";

export type LoaderState = { b: number; r: number };

/** Effects drawn on a full-card canvas from the poster's own pixels. */
export const POSTER_EFFECTS = ["pdither", "grip", "vhs", "zine"] as const;
/** Effects drawn as a centred object over a scrim or skeleton. */
export const CENTRE_EFFECTS = ["logo", "wheel", "rodalogo", "pipe"] as const;
export const EFFECTS = ["vx", ...CENTRE_EFFECTS, ...POSTER_EFFECTS] as const;
export type Effect = (typeof EFFECTS)[number];

const TAU = Math.PI * 2;
const fract = (v: number) => v - Math.floor(v);
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => (v < 0.5 ? 4 * v ** 3 : 1 - (-2 * v + 2) ** 3 / 2);
const hash = (x: number, y: number) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const bay = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)];
/** Reveal order: coarse 4-cell blocks open in Bayer order, fine Bayer inside each block. */
const mask = (x: number, y: number) => BAYER[((y >> 2) & 3) * 4 + ((x >> 2) & 3)] * 0.8 + bay(x, y) * 0.2;
/** Luminance to three solid inks: black, primary, cream. */
const tone3 = (l: number, th: number) => {
  const g = l * l;
  return g < 0.55 ? (g / 0.55 > th ? 1 : 31) : (g - 0.55) / 0.45 > th ? 11 : 1;
};
const vnoise = (x: number, y: number) => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  return (
    (hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u) * (1 - v) +
    (hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u) * v
  );
};

/** Stable effect for a video: same source, same effect, on every render. */
export function effectFor(seed: string): Effect {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return EFFECTS[(h >>> 0) % EFFECTS.length];
}

/** Grid for a full-card canvas: square cells, finer for the poster effects. */
export function gridFor(effect: Effect, width: number, height: number): { cols: number; rows: number } {
  const w = width > 0 ? width : 320;
  const h = height > 0 ? height : 180;
  const across = (POSTER_EFFECTS as readonly string[]).includes(effect) ? 96 : effect === "vx" ? 72 : 64;
  const cell = Math.max(3, w / across);
  return { cols: Math.max(12, Math.round(w / cell)), rows: Math.max(8, Math.round(h / cell)) };
}

/** Wraps a centred field so it dissolves cell by cell during the reveal. */
export const fade =
  (frame: Frame, S: LoaderState): Frame =>
  (t, c, r) => {
    const f = frame(t, c, r);
    const q = S.r;
    return q > 0 ? (x, y) => (hash(x + 3, y + 7) < q * 1.2 ? 0 : f(x, y)) : f;
  };

/** Thin bar that follows the progress. */
export const bufField =
  (S: LoaderState): Frame =>
  (_t, c) =>
  (x) => {
    const u = (x + 0.5) / c;
    return u < S.b ? 1 : u < S.b + 0.06 ? 0.5 : 0.1;
  };

/**
 * What sits behind a centred loader or the viewfinder: 1 a dithered scrim over
 * the poster, 2 an opaque dark skeleton shimmer (no poster). Both open in
 * blocks during the reveal.
 */
export function backdrop(kind: 1 | 2, S: LoaderState, cols: number): Frame {
  if (kind === 1) return () => { const v = 30 + 0.72 * (1 - clamp(S.r * 1.15)); return () => v; };
  const k = 64 / cols;
  return (t) => {
    const r = S.r * 1.05;
    return (x, y) => {
      if (r > 0 && mask(x, y) < r) return 0;
      return 0.045 + 0.13 * (0.5 + 0.5 * Math.sin(x * k * 0.22 + t * 1.4 + Math.sin(y * k * 0.19 + t * 0.8) * 2)) > bay(x, y) ? 1 : 31;
    };
  };
}

const logoCell = (x: number, y: number) => {
  const LOGO = getLogoMask();
  const v = LOGO ? LOGO[y * LOGO_CELLS + x] : 0;
  if (!v) return 0;
  if (v >= 30) return v;
  if (v >= 10) {
    const g = v - 10;
    return 10 + (g > 0.8 ? 1 : 0.3 + g * 0.85);
  }
  return 1;
};

/** The logo condenses out of scattered dither, breathes, takes a scan; scatters away on reveal. */
export const logoFx =
  (S: LoaderState): Frame =>
  (t, c) => {
    const LOGO = getLogoMask();
    const N = LOGO_CELLS;
    if (!LOGO) return (x, y) => 0.07 + 0.06 * Math.sin(x * 0.5 + y * 0.3 + t * 2);
    const p = fract(t / 5.6);
    const k = (p < 0.24 ? ease(p / 0.24) : p > 0.94 ? 1 - ease((p - 0.94) / 0.06) : 1) * (1 - ease(clamp(S.r)));
    const sc = (1 - k) * (1 - k) * 15;
    const sweep = fract(t / 2.8) * 2.6 - 0.5;
    return (x, y) => {
      let sx = x;
      let sy = y;
      if (sc > 0.2) {
        sx = Math.round(x + (hash(x, y) - 0.5) * sc * 2);
        sy = Math.round(y + (hash(y + 17, x + 3) - 0.5) * sc * 2 + sc * 0.5);
        if (sx < 0 || sy < 0 || sx >= N || sy >= N) return 0;
      }
      const v = LOGO[sy * N + sx];
      if (!v) return 0;
      const dd = (x + y * 0.55) / c - sweep;
      if (v >= 30) return 30 + (v - 30) * k * k;
      if (dd > 0 && dd < 0.09) return 11.2;
      if (v >= 10) {
        const g = v - 10;
        return 10 + (g > 0.8 ? 1 : (0.3 + g * 0.85) * (x > 19 ? 0.72 + 0.28 * Math.sin(t * 7 - x * 0.7) : 1)) * (0.3 + 0.7 * k);
      }
      return 0.4 + 0.6 * k;
    };
  };

/** A wheel seen from the side: urethane grain, printed marks, cored hub, bearing, axle nut. */
export const wheelFx = (): Frame => (t, c) => {
  const R = c / 2;
  const rot = t * 0.85 + 0.16 * Math.sin(t * 1.9);
  return (x, y) => {
    const dx = (x + 0.5 - R) / R;
    const dy = (y + 0.5 - R) / R;
    const d = Math.hypot(dx, dy);
    if (d > 1) return 0;
    const an = Math.atan2(dy, dx) / TAU;
    const a = fract(an - rot);
    if (d > 0.52) {
      if (d > 0.66 && d < 0.8 && fract(a * 3) < 0.4) return 11;
      let tone = 0.74 - 0.3 * (dx * 0.55 + dy * 0.8) - 0.2 * hash((a * 40) | 0, (d * 7) | 0);
      if (d > 0.92) tone += 0.3;
      return Math.max(0.2, tone);
    }
    if (d > 0.31) return d > 0.36 && d < 0.47 && fract(a * 5) < 0.48 ? 0.05 : 0.4;
    if (d > 0.15) return d > 0.19 && d < 0.27 && fract(fract(an - rot * 0.5) * 7) < 0.32 ? 0.2 : 10.95;
    return d < 0.075 ? 1 : 0.28;
  };
};

/** A wheel that turns into the logo, cell by cell, as the progress fills. */
export const rodaLogoFx = (S: LoaderState): Frame => {
  const wheel = wheelFx();
  return (t, c, r) => {
    const f = wheel(t * (1 + S.b), c, r);
    const m = ease(clamp((S.b - 0.25) / 0.6)) * 1.02;
    return (x, y) => (hash(x + 11, y + 5) < m ? logoCell(x, y) : f(x, y));
  };
};

/** Half-pipe: the dot pumps higher as the progress fills and airs out of the coping at the end. 72x30 cells. */
export const pipeFx = (S: LoaderState): Frame => {
  const C = 72;
  const top = 9;
  const bot = 25;
  const rad = bot - top;
  const xl = 6;
  const xr = C - 7;
  const flat = xr - rad - (xl + rad);
  const half = flat / 2 + (rad * Math.PI) / 2;
  const mid = (xl + xr) / 2;
  const surf = new Float32Array(C);
  const lineB = new Float32Array(C);
  for (let x = 0; x < C; x++) {
    const X = x + 0.5;
    surf[x] =
      X < xl || X > xr ? top
      : X < xl + rad ? top + Math.sqrt(rad * rad - (xl + rad - X) ** 2)
      : X > xr - rad ? top + Math.sqrt(rad * rad - (X - (xr - rad)) ** 2)
      : bot;
  }
  for (let x = 0; x < C; x++) lineB[x] = Math.max(surf[x] + 1.15, surf[x - 1] || 0, surf[x + 1] || 0);
  const pos = (s: number): [number, number] => {
    const g = s < 0 ? -1 : 1;
    const u = Math.abs(s);
    if (u <= flat / 2) return [mid + s, bot - 2];
    if (u <= half) {
      const th = (u - flat / 2) / rad;
      return [mid + g * (flat / 2 + (rad - 2) * Math.sin(th)), top + (rad - 2) * Math.cos(th)];
    }
    return [mid + g * (flat / 2 + rad - 2), top - (u - half)];
  };
  const pts = new Float32Array(10);
  return (t) => {
    const b = clamp(S.b);
    const A = half * (0.4 + 0.82 * b);
    const fillX = xl + (xr - xl) * b;
    for (let i = 0; i < 5; i++) {
      const q = pos(A * Math.sin(2.3 * (t - i * 0.055)));
      pts[i * 2] = q[0];
      pts[i * 2 + 1] = q[1];
    }
    return (x, y) => {
      const X = x + 0.5;
      const Y = y + 0.5;
      let ex = X - pts[0];
      let ey = Y - pts[1];
      if (ex * ex + ey * ey < 3.3) return 11;
      for (let i = 1; i < 5; i++) {
        ex = X - pts[i * 2];
        ey = Y - pts[i * 2 + 1];
        if (ex * ex + ey * ey < 1.9) return 10.8 - i * 0.16;
      }
      const sy = surf[x];
      if (Y < sy) return 0;
      if ((x === xl || x === xr) && y === top) return 11;
      if (Y < lineB[x]) return 1;
      return x < fillX ? 0.5 - 0.012 * (Y - sy) : 0.13;
    };
  };
};

const GLYPH: Record<string, string> = {
  "0": "111101101101111", "1": "010110010010111", "2": "111001111100111", "3": "111001111001111",
  "4": "101101111001001", "5": "111100111001111", "6": "111100111101111", "7": "111001010010010",
  "8": "111101111101111", "9": "111101111001111", R: "110101110101101", E: "111100110100111",
  C: "111100100100111", B: "110101110101110", U: "101101101101111", F: "111100110100100",
  "%": "101001010100101", ":": "000010000010000", P: "111101111100100", L: "100100100100111",
  A: "010101111101101", Y: "101101010010010", W: "101101101111101",
};

/**
 * VX1000 viewfinder for a C x R box: HUD pinned to the corners, vignette fitted
 * to the box, real BUF readout. On reveal the HUD dissolves and the vignette opens.
 */
export const vxFx = (S: LoaderState, C: number, R: number, bg: Frame | null): Frame => {
  const stat = new Float32Array(C * R);
  const m = new Float32Array(C * R);
  const qm = new Float32Array(C * R);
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
  const cx = C >> 1;
  const cy = R >> 1;
  for (let y = 0; y < R; y++)
    for (let x = 0; x < C; x++) {
      const dx = Math.abs((x + 0.5 - C / 2) / (C / 2));
      const dy = Math.abs((y + 0.5 - R / 2) / (R / 2));
      qm[y * C + x] = Math.pow(dx, 2.6) + Math.pow(dy, 2.6);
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
      set(stat, x + i * sx, y, 1);
      if (i < 5) set(stat, x, y + i * sy, 1);
    }
  });
  for (let i = 2; i < 5; i++) {
    set(stat, cx - i, cy, 0.9);
    set(stat, cx + i, cy, 0.9);
    set(stat, cx, cy - i, 0.9);
    set(stat, cx, cy + i, 0.9);
  }
  const pad = (n: number) => (n < 10 ? "0" : "") + n;
  const wide = C >= 64;
  return (t, cols, rows) => {
    const reduced = prefersReducedMotion();
    const r = S.r;
    const open = 1.02 + r * r * 4;
    const g = bg ? bg(t, cols, rows) : null;
    m.set(stat);
    rect(m, 7, 6, 19, 7, 30.85);
    if (reduced || fract(t) < 0.56) rect(m, 8, 8, 3, 3, 21);
    text("REC", 13, 7, 1);
    if (wide) {
      const tc = "0:" + pad(Math.floor(t) % 60) + ":" + pad(Math.floor(fract(t) * 30));
      rect(m, C - 36, 6, 29, 7, 30.85);
      text(tc, C - 35, 7, 11);
    }
    const bt = "BUF " + Math.round(clamp(S.b) * 100) + "%";
    rect(m, 7, R - 13, bt.length * 4 + 1, 7, 30.85);
    text(bt, 8, R - 12, 1);
    if (wide) {
      const bx = C - 20;
      const by = R - 12;
      rect(m, bx - 1, by - 1, 14, 7, 30.85);
      rect(m, bx, by, 11, 5, 1);
      rect(m, bx + 1, by + 1, 9, 3, 30.99);
      rect(m, bx + 11, by + 1, 1, 3, 1);
      for (let i = 0; i < 3; i++) if (i < 2 || fract(t * 0.5) < 0.5 || reduced) rect(m, bx + 1 + i * 3, by + 1, 2, 3, 11);
    }
    const ty = Math.floor(fract(t * 0.13) * (R + 8)) - 4;
    const fr = (t * 24) | 0;
    const hud = r * 1.25;
    return (x, y) => {
      const i = y * C + x;
      const v = m[i];
      if (v && !(r > 0 && hash(x + 1, y + 5) < hud)) return v;
      const q = qm[i];
      if (q > open) return 30 + Math.min(1.2, (q - open) * 1.7);
      if (y >= ty && y < ty + 2 && r < 0.4) return 0.1 + 0.3 * hash(x + fr * 7, y);
      return g ? g(x, y) : 0;
    };
  };
};

/* ---------- effects drawn from the poster's pixels (L = luminance per cell, or null) ---------- */

/** The poster itself in three inks, blocky at first, finer as the progress fills. */
export const pditherFx = (S: LoaderState, L: Float32Array | null, C: number, R: number): Frame => (t) => {
  const b = S.b;
  const r = S.r * 1.05;
  const q = b < 0.18 ? 8 : b < 0.42 ? 4 : b < 0.72 ? 2 : 1;
  const scan = Math.floor(fract(t * 0.35) * (R + 6));
  return (x, y) => {
    if (r > 0 && mask(x, y) < r) return 0;
    if (!L) return 31;
    const bx = (x / q) | 0;
    const by = (y / q) | 0;
    const cx = Math.min(C - 1, bx * q + (q >> 1));
    const cy = Math.min(R - 1, by * q + (q >> 1));
    let l = L[cy * C + cx];
    if (y >= scan - 2 && y < scan && b < 1) l = Math.min(1, l + 0.3);
    return tone3(l, bay(bx, by));
  };
};

/** Grip tape: black grit that wears through to the image as the progress fills. */
export const gripFx = (S: LoaderState, L: Float32Array | null, C: number, R: number): Frame => {
  const W = new Float32Array(C * R);
  const k = (9 * C) / 96;
  for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) W[y * C + x] = 0.62 * vnoise(x / k, y / k) + 0.38 * hash(x, y);
  return (t) => {
    const lim = S.b * 1.04;
    const r = S.r * 1.05;
    const fr = (t * 6) | 0;
    return (x, y) => {
      if (r > 0 && mask(x, y) < r) return 0;
      const i = y * C + x;
      const w = W[i];
      if (w < lim) return w > lim - 0.035 && lim < 1 ? 11 : L ? tone3(L[i], bay(x, y)) : 31;
      const h = hash(x * 1.7 + 3, y * 2.3 + 1);
      return h > 0.955 ? (hash(x + fr, y) > 0.35 ? 11 : 1) : h > 0.86 && hash(x, y + fr) > 0.6 ? 1 : 31;
    };
  };
};

/** VHS tape: rewinds, rolls with tracking bars, then locks. */
export const vhsFx = (S: LoaderState, L: Float32Array | null, C: number, R: number): Frame => {
  const mk = (s: string) => {
    const a = new Uint8Array(C * R);
    let x = 5;
    const put = (px: number, py: number, v: number) => {
      if (px >= 0 && py >= 0 && px < C && py < R) a[py * C + px] = v;
    };
    for (let j = 0; j < 7; j++) for (let i = 0; i < s.length * 4 + 1; i++) put(4 + i, 4 + j, 1);
    for (const ch of s) {
      const g = GLYPH[ch];
      if (g) for (let i = 0; i < 15; i++) if (g[i] === "1") put(x + (i % 3), 5 + ((i / 3) | 0), 2);
      x += 4;
    }
    return a;
  };
  const REW = mk("REW");
  const PLAY = mk("PLAY");
  return (t) => {
    const reduced = prefersReducedMotion();
    const b = S.b;
    const r = S.r;
    const rew = b < 0.28;
    const loose = (1 - b) * (1 - b);
    const fr = (t * 24) | 0;
    const roll = rew ? Math.floor(t * 70) : Math.floor(loose * Math.sin(t * 1.7) * 6);
    const hb = b >= 1 ? 0 : 1 + loose * 7;
    const y1 = fract(t * 0.21) * R;
    const y2 = fract(t * 0.21 + 0.47) * R;
    const wipe = r * (R + 2);
    const hud = rew ? REW : PLAY;
    const blink = reduced || fract(t * 1.5) < 0.6;
    return (x, y) => {
      if (r > 0) {
        if (y < wipe - 1) return 0;
        if (y < wipe) return 11;
      }
      const h = hud[y * C + x];
      if (h && (blink || h === 1) && b < 1) return h === 2 ? 11 : 31;
      const band = hb && (Math.abs(y - y1) < hb || Math.abs(y - y2) < hb * 0.6);
      const foot = y >= R - 3 && b < 1;
      if ((band || foot) && hash(x + fr * 13, y) > 0.5) return hash(x, y + fr) > 0.55 ? 11 : 31;
      if (!L) return 31;
      const yy = (((y + roll) % R) + R) % R;
      const dx = Math.round(loose * 12 * (hash(yy, fr) - 0.5) + (band ? 5 : 0) + (foot ? 9 : 0) + loose * 4 * Math.sin(y * 0.17 + t * 5));
      const sx = (((x + dx) % C) + C) % C;
      return tone3(L[yy * C + sx] * (y & 1 ? 0.8 : 1), bay(x, y));
    };
  };
};

/** Halftone zine: a 45° dot screen on cream paper, coarse to fine, a primary plate out of register. */
export const zineFx = (S: LoaderState, L: Float32Array | null, C: number, R: number): Frame => (t) => {
  const b = S.b;
  const r = S.r * 1.05;
  const k = C / 96;
  const P = (b < 0.2 ? 11 : b < 0.42 ? 8 : b < 0.66 ? 5.5 : b < 0.88 ? 3.6 : 2.5) * k;
  const grow = 0.3 + 0.7 * clamp(b * 1.25);
  const ca = 0.7071;
  const off = P * 0.3;
  const dot = (x: number, y: number, gain: number) => {
    if (!L) return false;
    const u = (x * ca + y * ca) / P;
    const v = (y * ca - x * ca) / P;
    const cu = Math.floor(u) + 0.5;
    const cv = Math.floor(v) + 0.5;
    const px = Math.min(C - 1, Math.max(0, ((cu - cv) * ca * P) | 0));
    const py = Math.min(R - 1, Math.max(0, ((cu + cv) * ca * P) | 0));
    const d = Math.hypot(u - cu, v - cv) * 1.5;
    const dark = 1 - L[py * C + px];
    return d < Math.sqrt(dark) * gain * (1 + 0.06 * Math.sin(t * 3 + cu + cv));
  };
  return (x, y) => {
    if (r > 0 && mask(x, y) < r) return 0;
    if (!L) return 11;
    if (dot(x, y, grow)) return 31;
    if (dot(x + off, y - off, grow * 0.5)) return 1;
    return 11;
  };
};

/**
 * Luminance per cell (0..1, contrast-stretched) of an image drawn to cover a
 * C x R grid; without an image, the logo on a dark frame. Returns null if the
 * pixels can't be read (no CORS on the poster's host).
 */
export function luminance(image: HTMLImageElement | null, logo: HTMLImageElement | null, C: number, R: number): Float32Array | null {
  try {
    const cv = document.createElement("canvas");
    cv.width = C;
    cv.height = R;
    const g = cv.getContext("2d", { willReadFrequently: true });
    if (!g) return null;
    g.fillStyle = "#0b0e08";
    g.fillRect(0, 0, C, R);
    if (image) {
      if (!image.complete || !image.naturalWidth) return null;
      const s = Math.max(C / image.naturalWidth, R / image.naturalHeight);
      const w = image.naturalWidth * s;
      const h = image.naturalHeight * s;
      g.imageSmoothingQuality = "high";
      g.drawImage(image, (C - w) / 2, (R - h) / 2, w, h);
    } else {
      if (!logo) return null;
      const s = Math.max(36, Math.floor((Math.min(C, R) * 0.84) / 36) * 36);
      const gr = g.createRadialGradient(C / 2, R / 2, 0, C / 2, R / 2, Math.max(C, R) * 0.6);
      gr.addColorStop(0, "#2a331c");
      gr.addColorStop(1, "#050604");
      g.fillStyle = gr;
      g.fillRect(0, 0, C, R);
      g.imageSmoothingEnabled = false;
      g.drawImage(logo, (C - s) >> 1, (R - s) >> 1, s, s);
    }
    const px = g.getImageData(0, 0, C, R).data;
    const L = new Float32Array(C * R);
    for (let i = 0; i < C * R; i++) L[i] = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) / 255;
    let lo = 0;
    let hi = 1;
    if (image) {
      const sorted = Float32Array.from(L).sort();
      lo = sorted[(C * R * 0.02) | 0];
      hi = Math.max(lo + 0.2, sorted[(C * R * 0.98) | 0]);
    }
    for (let i = 0; i < C * R; i++) L[i] = clamp((L[i] - lo) / (hi - lo));
    return L;
  } catch {
    return null;
  }
}
