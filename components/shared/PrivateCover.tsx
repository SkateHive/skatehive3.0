import type { CSSProperties } from "react";

export default function PrivateCover({alt = "", style}: {alt?: string; style?: CSSProperties}) {
  return (
    <picture style={{ display: "block", width: "100%", ...style }}>
      <source media="(prefers-reduced-motion: no-preference)" srcSet="/images/private-post-noise.webp" />
      <img alt={alt} src="/images/private-post-noise.png" width={1200} height={630} loading="lazy"
        style={{ display: "block", width: "100%", height: "100%", objectFit: "cover", imageRendering: "pixelated" }} />
    </picture>
  );
}
