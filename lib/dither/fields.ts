/**
 * The Skatehive logo rasterised for the video loader effects (effects.ts):
 * one cell per logo pixel, sampled from /embed-brand/logo.svg.
 */

export const LOGO_CELLS = 36;
let logoMask: Float32Array | null = null;
let logoPromise: Promise<Float32Array | null> | null = null;
let logoImage: HTMLImageElement | null = null;

/** The logo mask once loadLogoMask() has resolved, else null. */
export const getLogoMask = () => logoMask;
/** The loaded logo image (for effects that draw it), else null. */
export const getLogoImage = () => logoImage;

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
        logoImage = image;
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
