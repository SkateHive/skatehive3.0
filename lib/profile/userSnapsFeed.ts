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
        ? typeof snap.post_json_metadata === "string"
          ? snap.post_json_metadata
          : JSON.stringify(snap.post_json_metadata)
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

/**
 * True for a Skatehive snap: a reply to a peak.snaps container tagged with the
 * community. peak.snaps is shared with PeakD, so the container alone is not enough.
 */
export function isSnap(post: { parent_author?: string; json_metadata?: unknown }): boolean {
  if (post.parent_author !== HIVE_CONFIG.THREADS.AUTHOR) return false;
  let meta: any = post.json_metadata;
  if (typeof meta === "string") {
    try {
      meta = JSON.parse(meta);
    } catch {
      return false;
    }
  }
  return Array.isArray(meta?.tags) && meta.tags.includes(HIVE_CONFIG.COMMUNITY_TAG);
}

// Page 1 requests, shared by the early prefetch and the grid so neither fires a
// duplicate. Short-lived so a later visit to the profile sees new snaps.
export const PAGE1_TTL_MS = 10_000;
const page1 = new Map<string, { promise: Promise<any>; at: number }>();

const fetchPage = (username: string, page: number) =>
  fetch(userSnapsUrl(username, page)).then((res) => {
    if (!res.ok) throw new Error(`API request failed: ${res.status}`);
    return res.json();
  });

function freshPage1(key: string, now: number) {
  const hit = page1.get(key);
  if (hit && now - hit.at < PAGE1_TTL_MS) return hit.promise;
  page1.delete(key);
  return undefined;
}

function requestPage1(key: string, now: number): Promise<any> {
  const promise = fetchPage(key, 1);
  promise.catch(() => page1.delete(key)); // a failed request is not reused
  page1.set(key, { promise, at: now });
  return promise;
}

/** Starts page 1 early unless a fresh or in-flight request already exists. */
export function prefetchUserSnaps(username: string, now = Date.now()): void {
  const key = username.toLowerCase();
  if (!freshPage1(key, now)) requestPage1(key, now);
}

export function fetchUserSnapsPage(username: string, page: number, now = Date.now()): Promise<any> {
  const key = username.toLowerCase();
  if (page !== 1) return fetchPage(key, page);
  return freshPage1(key, now) ?? requestPage1(key, now);
}

/** Drops page 1 for a profile, e.g. when its page unmounts. */
export function clearUserSnapsPrefetch(username: string): void {
  page1.delete(username.toLowerCase());
}
