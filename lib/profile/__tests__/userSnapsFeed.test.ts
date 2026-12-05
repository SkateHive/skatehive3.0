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

assert.strictEqual(isSnap({ parent_author: "peak.snaps" }), true);
assert.strictEqual(isSnap({ parent_author: "" }), false);

// Prefetch is consumed once by page 1; later calls fetch again.
(async () => {
  const urls: string[] = [];
  (globalThis as any).fetch = async (url: string) => {
    urls.push(url);
    return { ok: true, json: async () => ({ data: [], n: urls.length }) };
  };
  prefetchUserSnaps("Bob");
  prefetchUserSnaps("bob"); // same key, no second request
  assert.strictEqual(urls.length, 1);
  assert.strictEqual((await fetchUserSnapsPage("bob", 1)).n, 1);
  assert.strictEqual((await fetchUserSnapsPage("bob", 1)).n, 2);
  await fetchUserSnapsPage("bob", 2);
  assert.ok(urls[2].endsWith("page=2"));
  console.log("userSnapsFeed tests passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
