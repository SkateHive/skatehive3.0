import { hasPrivateContent } from "@/lib/hive/privatePostPreview";
import { extractImageUrls } from "@/lib/utils/extractImageUrls";

const SUMMARY_CHARS = 600;
const MAX_EXTRA_IMAGES = 4;
// Same shapes PostCard reads through extractImageUrls / extractYoutubeLinks.
const IMAGE_RE = /!\[.*?\]\((.*?)\)/g;
const YOUTUBE_RE =
  /<iframe[^>]*src=["'](?:https?:)?\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?(?:[^"'\s>]*&)?v=|shorts\/)|youtu\.be\/)[a-zA-Z0-9_-]{11}[^"']*["'][^>]*><\/iframe>|https?:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?(?:[^\s]*&)?v=|shorts\/)|youtu\.be\/)[a-zA-Z0-9_-]{11}[^\s]*/gi;

/** Matches that are not fully inside the first `SUMMARY_CHARS` characters. */
function matchesPastHead(body: string, re: RegExp): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(re)) {
    if ((m.index ?? 0) + m[0].length > SUMMARY_CHARS) out.push(m[0]);
  }
  return out;
}

/**
 * Trim a post's body to what a listing card needs, so ISR pages and their RSC
 * payload don't serialize every full body.
 *
 * PostCard uses `body` only for a text summary and to find thumbnails
 * (markdown images, YouTube links). The slim body keeps the first 600
 * characters plus up to four images and the first YouTube link from the rest.
 * Private posts are returned untouched: the client needs the whole encrypted
 * body to decrypt them.
 */
export function slimPostForCard<T extends object>(post: T): T {
  // Callers' types are often narrower than the bridge objects they hold
  // (e.g. RankedPost), but the body and metadata are there at runtime.
  const source = post as { body?: unknown; json_metadata?: unknown };
  const body = typeof source?.body === "string" ? source.body : "";
  if (body.length <= SUMMARY_CHARS || hasPrivateContent({ body, json_metadata: source.json_metadata })) {
    return post;
  }

  const head = body.slice(0, SUMMARY_CHARS);
  // Keep only images PostCard would accept, so rejected URLs do not use up the slots.
  const extras = matchesPastHead(body, IMAGE_RE)
    .filter((image) => extractImageUrls(image).length > 0)
    .slice(0, MAX_EXTRA_IMAGES);
  if (!YOUTUBE_RE.test(head)) {
    const video = matchesPastHead(body, YOUTUBE_RE)[0];
    if (video) extras.push(video);
  }
  YOUTUBE_RE.lastIndex = 0;

  return { ...post, body: [head, ...extras].join("\n\n") };
}

/**
 * Drop the vote list from a listing post. A busy post carries hundreds of
 * `{voter, rshares}` entries, which made up about half of a cached tag page.
 * The listing reloads the posts in the browser (one bridge call) to restore
 * the vote count and "you voted" state, and the vote list popover already
 * fetches the full votes when it opens.
 */
export function withoutVotes<T extends object>(post: T): T {
  return "active_votes" in post ? { ...post, active_votes: [] } : post;
}
