import { Discussion } from "@hiveio/dhive";
import { HIVE_CONFIG } from "@/config/app.config";

export const SNAP_PAGE_SIZE = 20;

/** A user's snaps from api.skatehive.app (newest first, paginated). */
export function userSnapsUrl(username: string, page: number): string {
  const author = encodeURIComponent(username.toLowerCase());
  return `https://api.skatehive.app/api/v2/feed?author=${author}&limit=${SNAP_PAGE_SIZE}&page=${page}`;
}

/**
 * Normalizes one page of the feed API into Discussion-shaped snaps.
 * Returns null when the payload has no list we recognize.
 */
export function parseUserSnapsPage(data: any): { items: Discussion[]; hasNext: boolean } | null {
  const list = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : null;
  if (!list) return null;
  const items = list
    .filter((snap: any) => snap && snap.permlink)
    .map((snap: any) => ({
      ...snap,
      json_metadata: snap.post_json_metadata
        ? JSON.stringify(snap.post_json_metadata)
        : typeof snap.json_metadata === "string"
          ? snap.json_metadata
          : JSON.stringify(snap.json_metadata || {}),
    }));
  const hasNext =
    typeof data?.pagination?.hasNextPage === "boolean"
      ? data.pagination.hasNextPage
      : list.length >= SNAP_PAGE_SIZE;
  return { items, hasNext };
}

/** True for a snap: a reply to a peak.snaps container, not a blog post. */
export function isSnap(post: { parent_author?: string }): boolean {
  return post.parent_author === HIVE_CONFIG.THREADS.AUTHOR;
}

// Page 1 requested before the profile resolves, so the snaps grid does not
// wait for get_accounts. Each entry is used once.
const prefetched = new Map<string, Promise<any>>();

const fetchPage = (username: string, page: number) =>
  fetch(userSnapsUrl(username, page)).then((res) => {
    if (!res.ok) throw new Error(`API request failed: ${res.status}`);
    return res.json();
  });

export function prefetchUserSnaps(username: string): void {
  const key = username.toLowerCase();
  if (prefetched.has(key)) return;
  const promise = fetchPage(key, 1);
  promise.catch(() => {}); // the consumer sees the error; avoid an unhandled rejection
  prefetched.set(key, promise);
}

export function fetchUserSnapsPage(username: string, page: number): Promise<any> {
  const key = username.toLowerCase();
  const hit = page === 1 ? prefetched.get(key) : undefined;
  if (hit) {
    prefetched.delete(key);
    return hit;
  }
  return fetchPage(key, page);
}
