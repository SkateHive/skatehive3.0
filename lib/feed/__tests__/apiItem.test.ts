/**
 * Run with tsx: npx tsx lib/feed/__tests__/apiItem.test.ts
 */
import assert from "node:assert";
import { apiChildrenCount, apiItemToDiscussion, softPostFromFeed } from "../apiItem";

assert.strictEqual(apiChildrenCount(2), 2, "v2 API sends a number");
assert.strictEqual(apiChildrenCount(0), 0);
assert.strictEqual(apiChildrenCount("5"), 5);
assert.strictEqual(apiChildrenCount([{}, {}, {}]), 3, "older shape: the replies themselves");
assert.strictEqual(apiChildrenCount(undefined), 0);
assert.strictEqual(apiChildrenCount(null), 0);
assert.strictEqual(apiChildrenCount("x"), 0);
assert.strictEqual(apiChildrenCount(-1), 0);

// Soft-post fields survive the conversion and become an overlay.
const soft = apiItemToDiscussion({
  author: "skateuser",
  permlink: "p1",
  post_json_metadata: { skatehive_user: "hash" },
  is_soft_post: true,
  soft_post_author: "bijikweb",
  soft_post_display_name: "Bijikcoin",
  soft_post_avatar: "https://a/x.svg",
});
assert.deepStrictEqual(softPostFromFeed(soft), {
  author: "skateuser",
  permlink: "p1",
  user: { id: "", handle: "bijikweb", display_name: "Bijikcoin", avatar_url: "https://a/x.svg" },
});
assert.strictEqual(softPostFromFeed(soft)!.user.id, "", "id stays falsy until the lookup fills it");

// A regular post carries no soft-post fields and no overlay.
const plain = apiItemToDiscussion({ author: "alice", permlink: "p2", children: 3 });
assert.strictEqual("is_soft_post" in plain, false);
assert.strictEqual(softPostFromFeed(plain), null);
assert.strictEqual(plain.children, 3);
assert.strictEqual(plain.json_metadata, "{}");

console.log("apiItem: ok");
