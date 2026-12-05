import { useMemo } from "react";
import type { PrivatePayload } from "@/public/private-magposts/crypto.mjs";
import { privatePostHtml } from "@/lib/markdown/privatePostHtml";
import { readPrivatePostImages } from "@/lib/hive/privatePostImages";
import PrivateImage from "./PrivateImage";

export default function PrivatePostBody({ plain }: { plain: PrivatePayload }) {
  const html = useMemo(() => privatePostHtml(plain.body), [plain.body]);
  return <>
    <div className="markdown-body" dangerouslySetInnerHTML={{ __html: html }} />
    {readPrivatePostImages(plain.metadata).map((image, index) =>
      <PrivateImage key={image.cid + index} image={image} index={index} />
    )}
  </>;
}
