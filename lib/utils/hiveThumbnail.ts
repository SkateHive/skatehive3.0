/**
 * Small covers through the Hive image proxy (images.hive.blog), which is free
 * and is not the Vercel image optimizer. A 120px cover was downloading the
 * full-size original, up to 5 MB for a GIF.
 *
 * We build the `/p/<base58 url>` form that `images.hive.blog/160x0/<url>`
 * redirects to: it skips that redirect and accepts `format=jpeg`, which turns
 * a GIF into one still frame (2.2 MB -> 10 KB) instead of a resized animation.
 */

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58(bytes: Uint8Array): string {
  let n = BigInt(0);
  for (const b of bytes) n = n * BigInt(256) + BigInt(b);
  let out = "";
  while (n > BigInt(0)) {
    out = B58[Number(n % BigInt(58))] + out;
    n /= BigInt(58);
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

export const isGifUrl = (url: string) => /\.gif\b/i.test(url);

/** Proxied, resized cover URL. Relative or non-http URLs pass through. */
export function hiveThumbnail(url: string, width = 160): string {
  if (!/^https?:\/\//i.test(url)) return url;
  // images.hive.blog answers 403 for Odysee covers; Odysee has its own resizer.
  if (/^https:\/\/thumbs\.odycdn\.com\//i.test(url))
    return `https://thumbnails.odycdn.com/optimize/s:${width}:0/quality:85/plain/${url}`;
  const format = isGifUrl(url) ? "jpeg" : "match";
  const encoded = base58(new TextEncoder().encode(url));
  return `https://images.hive.blog/p/${encoded}?format=${format}&mode=fit&width=${width}`;
}

/** Card-sized spot photo. Only images.hive.blog resizes; other hosts are used as they are. */
export function spotPhoto(url: string): string {
  return /^https:\/\/images\.hive\.blog\//i.test(url) ? hiveThumbnail(url, 640) : url;
}

/** First image that is not a GIF, else the first image (a GIF). */
export function pickCover(images: string[]): string | undefined {
  return images.find((u) => !isGifUrl(u)) ?? images[0];
}
