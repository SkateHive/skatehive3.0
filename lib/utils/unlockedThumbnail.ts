import type { PrivatePayload } from "@/public/private-magposts/crypto.mjs";
import { privatePostHtml } from "@/lib/markdown/privatePostHtml";
import { extractPostThumbnail } from "./postThumbnail";

export function unlockedThumbnail(plain: PrivatePayload): string | null {
  const cover = plain.metadata?.thumbnail;
  const selectedCover = Array.isArray(cover) ? cover.find(url => typeof url === "string" && url.trim()) : cover;
  if (typeof selectedCover === "string" && selectedCover.trim()) return selectedCover;
  const thumbnail = extractPostThumbnail({ body: plain.body, json_metadata: plain.metadata });
  if (thumbnail || !/(?:<img\b|!\[)/i.test(plain.body)) return thumbnail;
  // Older magazine posts embed photos directly in HTML.
  const template = document.createElement("template");
  template.innerHTML = privatePostHtml(plain.body);
  return template.content.querySelector("img[src]")?.getAttribute("src") ?? null;
}
