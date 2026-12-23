"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { mountDither, parseRgb, prefersReducedMotion, type Frame, type Rgb } from "@/lib/dither/engine";
import {
  backdrop,
  bufField,
  effectFor,
  fade,
  gridFor,
  gripFx,
  logoFx,
  luminance,
  pditherFx,
  pipeFx,
  POSTER_EFFECTS,
  rodaLogoFx,
  vhsFx,
  vxFx,
  wheelFx,
  zineFx,
  type Effect,
  type LoaderState,
} from "@/lib/dither/effects";
import { getLogoImage, loadLogoMask } from "@/lib/dither/fields";

const CREAM: Rgb = [252, 248, 201];
const RED: Rgb = [255, 90, 60];
const BLACK: Rgb = [5, 6, 4];
const LIME: Rgb = [167, 255, 0];

/** How long the loader takes to turn into the video once it can play. */
const REVEAL_MS = 1100;

type Props = {
  /** Poster URL, if the video has one. Some effects are drawn from its pixels. */
  poster?: string | null;
  /** Picks the effect: the same seed (the video URL) always gets the same one. */
  seed: string;
  /** Buffered fraction of the video, 0..1, read every frame. */
  getBuffered: () => number;
  /** True once the video can play: the loader then turns into the video. */
  ready: boolean;
  /** Called when the reveal has finished and the loader can be unmounted. */
  onRevealEnd: () => void;
};

const PIXELATED: CSSProperties = { imageRendering: "pixelated", display: "block", position: "absolute" };
const FILL: CSSProperties = { ...PIXELATED, inset: 0, width: "100%", height: "100%" };
const MID: CSSProperties = {
  ...PIXELATED,
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
  width: "min(42%, 180px)",
  aspectRatio: "1 / 1",
  height: "auto",
};
const MID_WIDE: CSSProperties = { ...MID, width: "min(72%, 320px)", aspectRatio: "72 / 30" };
const BAR: CSSProperties = { ...PIXELATED, left: 0, right: 0, bottom: 0, width: "100%", height: 4 };

const isPosterEffect = (fx: Effect) => (POSTER_EFFECTS as readonly string[]).includes(fx);

/**
 * Video loading overlay, "Sortido": each video gets one of nine dithered
 * effects (viewfinder, logo, wheel, wheel-to-logo, half-pipe, poster dither,
 * grip tape, VHS, halftone), chosen from its URL. Drawn on tiny canvases with
 * square cells at the card's shape; no DOM per glyph, nothing painted offscreen.
 * When the video can play, the loader turns into it instead of just vanishing.
 */
export default function DitherVideoLoader({ poster, seed, getBuffered, ready, onRevealEnd }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLCanvasElement>(null);
  const midRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLCanvasElement>(null);
  const bufferedRef = useRef(getBuffered);
  bufferedRef.current = getBuffered;
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const endRef = useRef(onRevealEnd);
  endRef.current = onRevealEnd;
  // Ready before the loader ever showed (cached video): skip the reveal.
  const skipRef = useRef(ready);

  useEffect(() => {
    if (skipRef.current) {
      endRef.current();
      return;
    }
    const root = rootRef.current;
    const fill = fillRef.current;
    const mid = midRef.current;
    const bar = barRef.current;
    if (!root || !fill || !mid || !bar) return;

    const hasPoster = !!poster;
    let fx: Effect = effectFor(seed);
    const S: LoaderState = { b: 0, r: 0 };
    const primary = parseRgb(getComputedStyle(root).color, LIME);
    const inks: Rgb[] = [primary, CREAM, RED, BLACK];
    let alive = true;

    // Poster pixels for the effects drawn from the image. A host without CORS
    // makes them unreadable: those videos fall back to the viewfinder.
    let posterImage: HTMLImageElement | null = null;
    const lumCache = new Map<string, Float32Array | null>();
    const lum = (cols: number, rows: number) => {
      const key = cols + "x" + rows;
      if (hasPoster && !posterImage) return null;
      if (!lumCache.has(key)) {
        const L = luminance(hasPoster ? posterImage : null, getLogoImage(), cols, rows);
        if (L) lumCache.set(key, L);
        return L;
      }
      return lumCache.get(key) ?? null;
    };
    if (isPosterEffect(fx) && hasPoster) {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => {
        if (!alive) return;
        posterImage = image;
        lumCache.clear();
        if (!lum(4, 4)) fx = "vx";
        mounted = "";
        mount();
      };
      image.onerror = () => {
        if (!alive) return;
        fx = "vx";
        mounted = "";
        mount();
      };
      image.src = poster as string;
    }
    loadLogoMask().then(() => {
      if (!alive || hasPoster || !isPosterEffect(fx)) return;
      lumCache.clear();
      mounted = "";
      mount();
    });

    let stops: Array<() => void> = [];
    let mounted = "";
    const mount = () => {
      const { width, height } = root.getBoundingClientRect();
      const { cols, rows } = gridFor(fx, width, height);
      const key = fx + cols + "x" + rows;
      if (key === mounted) return;
      mounted = key;
      root.dataset.effect = fx;
      stops.forEach((stop) => stop());
      stops = [];
      const add = (canvas: HTMLCanvasElement, c: number, r: number, frame: Frame, still?: number) =>
        stops.push(mountDither(canvas, c, r, frame, { inks, still }));

      if (fx === "vx") add(fill, cols, rows, vxFx(S, cols, rows, hasPoster ? null : backdrop(2, S, cols)), 7.4);
      else if (isPosterEffect(fx)) {
        const L = lum(cols, rows);
        const make = { pdither: pditherFx, grip: gripFx, vhs: vhsFx, zine: zineFx }[fx as "pdither"];
        add(fill, cols, rows, make(S, L, cols, rows), 1.3);
      } else add(fill, cols, rows, backdrop(hasPoster ? 1 : 2, S, cols));

      mid.style.display = "none";
      const centre = (c: number, r: number, frame: Frame, style: CSSProperties, still?: number) => {
        Object.assign(mid.style, style, { display: "block" });
        add(mid, c, r, frame, still);
      };
      if (fx === "logo") centre(36, 36, logoFx(S), MID, 2.1);
      else if (fx === "wheel") centre(34, 34, fade(wheelFx(), S), MID);
      else if (fx === "rodalogo") centre(36, 36, fade(rodaLogoFx(S), S), MID);
      else if (fx === "pipe") centre(72, 30, fade(pipeFx(S), S), MID_WIDE, 0.5);
      if (fx === "logo" || fx === "rodalogo") loadLogoMask();

      add(bar, 120, 2, fade(bufField(S), S));
    };
    mount();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(mount);
    resize?.observe(root);

    // Progress shown: the real buffer, or a slow approach to 90% while the
    // network hasn't said anything yet, so the effects always move forward.
    const t0 = performance.now();
    let r0 = 0;
    let raf = 0;
    const tick = (now: number) => {
      if (!alive) return;
      if (!readyRef.current) {
        let real = 0;
        try {
          real = bufferedRef.current();
        } catch {}
        S.b = Math.max(S.b, real, 0.9 * (1 - Math.exp(-(now - t0) / 4000)));
      } else {
        S.b = 1;
        if (prefersReducedMotion()) return endRef.current();
        if (!r0) {
          r0 = now;
          root.style.background = "transparent";
        }
        S.r = Math.min(1, (now - r0) / REVEAL_MS);
        if (S.r >= 1) return endRef.current();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      resize?.disconnect();
      stops.forEach((stop) => stop());
    };
  }, [poster, seed]);

  return (
    <div
      ref={rootRef}
      role="status"
      aria-label="Loading video"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        color: "var(--chakra-colors-primary, #a7ff00)",
        background: poster ? "transparent" : "#070905",
        pointerEvents: "none",
      }}
    >
      <canvas ref={fillRef} aria-hidden="true" style={FILL} />
      <canvas ref={midRef} aria-hidden="true" style={{ ...MID, display: "none" }} />
      <canvas ref={barRef} aria-hidden="true" style={BAR} />
    </div>
  );
}
