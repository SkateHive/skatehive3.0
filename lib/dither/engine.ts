/**
 * A tiny ordered-dither renderer for loaders, after the approach of dithercn
 * (github.com/opencoredev/dithercn, MIT).
 *
 * A field returns, per cell, `ink * 10 + tone` (ink index into the palette,
 * tone 0..1). The tone is cut by a Bayer 4×4 threshold into a canvas with one
 * pixel per cell, which CSS scales up without smoothing.
 *
 * One requestAnimationFrame loop paints every mounted canvas at ~30 fps.
 * Offscreen canvases (IntersectionObserver) and hidden tabs paint nothing.
 * Under prefers-reduced-motion each canvas shows a still frame, refreshed
 * a few times a second so live readouts (buffer %) stay current.
 */

export type Rgb = [number, number, number];
export type CellFn = (x: number, y: number) => number;
export type Frame = (t: number, cols: number, rows: number) => CellFn;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (v) => (v + 0.5) / 16
);

interface Item {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  cols: number;
  rows: number;
  frame: Frame;
  inks: Rgb[];
  still: number;
  visible: boolean;
}

const items = new Set<Item>();
let raf = 0;
let last = 0;
let observer: IntersectionObserver | null = null;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function paint(item: Item, t: number) {
  const { cols, rows, img, inks } = item;
  const data = img.data;
  const cell = item.frame(t, cols, rows);
  let p = 0;
  for (let y = 0; y < rows; y++) {
    const by = (y & 3) * 4;
    for (let x = 0; x < cols; x++, p += 4) {
      const v = cell(x, y);
      if (v > 0) {
        const k = v >= 10 ? Math.min(inks.length - 1, (v / 10) | 0) : 0;
        if (v - k * 10 > BAYER[by + (x & 3)]) {
          const c = inks[k];
          data[p] = c[0];
          data[p + 1] = c[1];
          data[p + 2] = c[2];
          data[p + 3] = 255;
          continue;
        }
      }
      data[p + 3] = 0;
    }
  }
  item.ctx.putImageData(img, 0, 0);
}

function loop(now: number) {
  raf = items.size > 0 ? requestAnimationFrame(loop) : 0;
  const reduced = prefersReducedMotion();
  if (document.hidden || now - last < (reduced ? 250 : 33)) return;
  last = now;
  const t = now / 1000;
  items.forEach((item) => {
    if (item.visible && item.canvas.isConnected) paint(item, reduced ? item.still : t);
  });
}

function getObserver(): IntersectionObserver | null {
  if (observer || typeof IntersectionObserver === "undefined") return observer;
  observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      items.forEach((item) => {
        if (item.canvas === entry.target) item.visible = entry.isIntersecting;
      });
    });
  });
  return observer;
}

/** Start drawing `frame` into `canvas`. Returns a function that stops it. */
export function mountDither(
  canvas: HTMLCanvasElement,
  cols: number,
  rows: number,
  frame: Frame,
  options: { inks: Rgb[]; still?: number }
): () => void {
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const item: Item = {
    canvas,
    ctx,
    img: ctx.createImageData(cols, rows),
    cols,
    rows,
    frame,
    inks: options.inks,
    still: options.still ?? 0.4,
    visible: true,
  };
  items.add(item);
  getObserver()?.observe(canvas);
  paint(item, item.still);
  if (!raf) raf = requestAnimationFrame(loop);
  return () => {
    items.delete(item);
    observer?.unobserve(canvas);
  };
}

/** Parse a computed CSS colour ("rgb(…)" / "rgba(…)") into an Rgb triple. */
export function parseRgb(css: string, fallback: Rgb): Rgb {
  const m = css.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : fallback;
}
