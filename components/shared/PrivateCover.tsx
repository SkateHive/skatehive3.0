import type { CSSProperties } from "react";

const covers = [
  "/images/private-post-noise",
  "/images/private-covers/waves",
  "/images/private-covers/ripples",
  "/images/private-covers/contours",
];

type Props = {
  post: { author: string; permlink: string };
  alt?: string;
  style?: CSSProperties;
};

export default function PrivateCover({ post, alt = "", style }: Props) {
  // Use the public post identity so every view, including SSR, picks the same artwork.
  let hash = 2166136261;
  for (const char of post.author + "/" + post.permlink) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  }
  const variant = (hash ^ (hash >>> 16)) >>> 0;
  const cover = covers[variant % covers.length];
  return (
    <picture style={{ display: "block", width: "100%", ...style }}>
      <source media="(prefers-reduced-motion: no-preference)" srcSet={cover + ".webp"} />
      <img alt={alt} src={cover + ".png"} width={1200} height={630} loading="lazy"
        style={{ display: "block", width: "100%", height: "100%", objectFit: "cover", imageRendering: "pixelated",
          transform: variant & 4 ? "scaleX(-1)" : undefined }} />
    </picture>
  );
}
