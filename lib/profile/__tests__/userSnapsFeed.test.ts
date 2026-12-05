/**
 * Profile snaps feed: URL, page parsing, snap filter and the one-shot prefetch.
 * Run with tsx: npx tsx lib/profile/__tests__/userSnapsFeed.test.ts
 */
import assert from "node:assert";
import {
  userSnapsUrl,
  parseUserSnapsPage,
  isSnap,
  prefetchUserSnaps,
  fetchUserSnapsPage,
  clearUserSnapsPrefetch,
  PAGE1_TTL_MS,
} from "../userSnapsFeed";

assert.strictEqual(
  userSnapsUrl("XVlad", 2),
  "https://api.skatehive.app/api/v2/feed?author=xvlad&limit=20&page=2"
);

// v2 shape: post_json_metadata object, pagination block.
const page = parseUserSnapsPage({
  data: [
    { author: "a", permlink: "p1", post_json_metadata: { image: ["x.jpg"] } },
    { author: "a", permlink: "p2", json_metadata: '{"a":1}' },
    { author: "a" },
  ],
  pagination: { hasNextPage: true },
});
assert.ok(page);
assert.strictEqual(page.items.length, 2);
assert.strictEqual(page.items[0].json_metadata, '{"image":["x.jpg"]}');
assert.strictEqual(page.items[1].json_metadata, '{"a":1}');
assert.strictEqual(page.hasNext, true);

// No pagination block: a short page is the last one.
assert.strictEqual(parseUserSnapsPage({ data: [{ permlink: "p" }] })!.hasNext, false);
assert.strictEqual(parseUserSnapsPage({ nope: 1 }), null);

const tagged = JSON.stringify({ tags: ["hive-173115", "skate"] });
assert.strictEqual(isSnap({ parent_author: "peak.snaps", json_metadata: tagged }), true);
assert.strictEqual(isSnap({ parent_author: "peak.snaps", json_metadata: { tags: ["hive-173115"] } }), true);
// peak.snaps is shared with PeakD: no community tag, not ours.
assert.strictEqual(isSnap({ parent_author: "peak.snaps", json_metadata: '{"tags":["peakd"]}' }), false);
assert.strictEqual(isSnap({ parent_author: "peak.snaps", json_metadata: "not json" }), false);
assert.strictEqual(isSnap({ parent_author: "", json_metadata: tagged }), false);

(async () => {
  const urls: string[] = [];
  let fail = false;
  (globalThis as any).fetch = async (url: string) => {
    urls.push(url);
    if (fail) return { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, json: async () => ({ data: [], n: urls.length }) };
  };
  const t = 1_000_000;

  // Prefetch, then the grid reuses it; a second prefetch does not refire.
  prefetchUserSnaps("Bob", t);
  prefetchUserSnaps("bob", t + 1);
  assert.strictEqual(urls.length, 1);
  assert.strictEqual((await fetchUserSnapsPage("bob", 1, t + 2)).n, 1);

  // Grid first (account cached in localStorage): the prefetch must not refire.
  await fetchUserSnapsPage("carol", 1, t);
  prefetchUserSnaps("carol", t + 5);
  assert.strictEqual(urls.length, 2);

  // Past the TTL, page 1 is fetched again so new snaps show up.
  assert.strictEqual((await fetchUserSnapsPage("bob", 1, t + PAGE1_TTL_MS + 1)).n, 3);

  // Leaving the profile drops it; coming back fetches fresh.
  clearUserSnapsPrefetch("bob");
  assert.strictEqual((await fetchUserSnapsPage("bob", 1, t + PAGE1_TTL_MS + 2)).n, 4);

  // Other pages are never cached.
  await fetchUserSnapsPage("bob", 2, t);
  assert.ok(urls[4].endsWith("page=2"));

  // A failed request is not reused.
  fail = true;
  await assert.rejects(fetchUserSnapsPage("dave", 1, t));
  fail = false;
  assert.strictEqual((await fetchUserSnapsPage("dave", 1, t + 1)).n, 7);

  console.log("userSnapsFeed tests passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
