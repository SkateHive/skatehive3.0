"use client";

import { useEffect, useRef } from "react";
import { mountDither, parseRgb, type Rgb } from "@/lib/dither/engine";
import {
  bufferField,
  loadLogoMask,
  logoField,
  LOGO_CELLS,
  skeletonField,
  squareRows,
  viewfinderField,
  VX_COLS,
  VX_ROWS,
} from "@/lib/dither/fields";

const CREAM: Rgb = [252, 248, 201];
const RED: Rgb = [255, 90, 60];
const BLACK: Rgb = [5, 6, 4];
const LIME: Rgb = [167, 255, 0];

type Props = {
  /** With a poster the loader is a VX1000 viewfinder over it; without one,
   *  a dithered skeleton with the Skatehive logo assembling in the middle. */
  hasPoster: boolean;
  /** Buffered fraction of the video, 0..1. Read every frame, so it can be a
   *  cheap getter on the <video> element instead of React state. */
  getBuffered: () => number;
};

const SKELETON_COLS = 64;
const SKELETON_ROWS = 36;

const PIXELATED: React.CSSProperties = {
  imageRendering: "pixelated",
  display: "block",
};

/**
 * Video loading overlay drawn with ordered dither on tiny canvases: no DOM
 * per glyph, no fonts, no sound, and it stops painting offscreen.
 */
export default function DitherVideoLoader({ hasPoster, getBuffered }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLCanvasElement>(null);
  const skeletonRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLCanvasElement>(null);
  const bufferedRef = useRef(getBuffered);
  bufferedRef.current = getBuffered;

  useEffect(() => {
    const root = rootRef.current;
    const main = mainRef.current;
    const bar = barRef.current;
    if (!root || !main || !bar) return;
    // Primary ink follows the theme (CSS var set by Chakra).
    const primary = parseRgb(getComputedStyle(root).color, LIME);
    const inks: Rgb[] = [primary, CREAM, RED, BLACK];
    const read = () => {
      try {
        return bufferedRef.current();
      } catch {
        return 0;
      }
    };
    // The full-card canvases are stretched to the card, so their row count
    // follows the card's aspect (square cells): portrait videos stay undistorted.
    let stops: Array<() => void> = [];
    let mountedRows = -1;
    const mount = () => {
      const { width, height } = root.getBoundingClientRect();
      const cols = hasPoster ? VX_COLS : SKELETON_COLS;
      const rows = squareRows(cols, width, height, hasPoster ? VX_ROWS : SKELETON_ROWS);
      if (rows === mountedRows) return;
      mountedRows = rows;
      stops.forEach((stop) => stop());
      stops = [];
      if (hasPoster) {
        stops.push(mountDither(main, VX_COLS, rows, viewfinderField(read, rows), { inks, still: 7.4 }));
      } else {
        if (skeletonRef.current) {
          stops.push(mountDither(skeletonRef.current, SKELETON_COLS, rows, skeletonField(), { inks }));
        }
        loadLogoMask();
        stops.push(mountDither(main, LOGO_CELLS, LOGO_CELLS, logoField(), { inks, still: 2.1 }));
      }
      stops.push(mountDither(bar, 120, 2, bufferField(read), { inks }));
    };
    mount();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(mount);
    resize?.observe(root);
    return () => {
      resize?.disconnect();
      stops.forEach((stop) => stop());
    };
  }, [hasPoster]);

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
        background: hasPoster ? "transparent" : "#070905",
        pointerEvents: "none",
      }}
    >
      {!hasPoster && (
        <canvas
          ref={skeletonRef}
          aria-hidden="true"
          style={{ ...PIXELATED, position: "absolute", inset: 0, width: "100%", height: "100%" }}
        />
      )}
      <canvas
        ref={mainRef}
        aria-hidden="true"
        style={
          hasPoster
            ? { ...PIXELATED, position: "absolute", inset: 0, width: "100%", height: "100%" }
            : {
                ...PIXELATED,
                position: "absolute",
                top: "50%",
                left: "50%",
                transform: "translate(-50%, -50%)",
                width: "min(42%, 180px)",
                aspectRatio: "1 / 1",
                height: "auto",
              }
        }
      />
      <canvas
        ref={barRef}
        aria-hidden="true"
        style={{ ...PIXELATED, position: "absolute", left: 0, right: 0, bottom: 0, width: "100%", height: 4 }}
      />
    </div>
  );
}
