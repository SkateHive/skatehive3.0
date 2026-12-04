import assert from "assert";
import { discussionToReplies, votedBy } from "../discussionTree";

const post = (author: string, permlink: string, replies: string[] = [], extra = {}) => ({
  author,
  permlink,
  body: `${author} says hi`,
  json_metadata: { app: "test" },
  author_payout_value: "0.010 HBD",
  active_votes: [{ voter: "carol", rshares: 100 }],
  children: replies.length,
  replies,
  ...extra,
});

// root -> a1 (-> b1 -> c1), spam, a2; keys as bridge.get_discussion returns them.
const map = {
  "root/p": post("root", "p", ["a/a1", "spam/s", "a/a2"]),
  "a/a1": post("a", "a1", ["b/b1"]),
  "b/b1": post("b", "b1", ["c/c1", "spam/s2"]),
  "c/c1": post("c", "c1"),
  "spam/s": post("spam", "s"),
  "spam/s2": post("spam", "s2"),
  "a/a2": post("a", "a2", [], { json_metadata: '{"app":"str"}', total_payout_value: "1.000 HBD" }),
};

const tree = discussionToReplies(map, "root", "p");
assert.deepStrictEqual(tree.map((r) => r.permlink), ["a1", "s", "a2"], "top level keeps chain order");
assert.strictEqual((tree[0].replies[0] as any).replies[0].permlink, "c1", "nests every level");
assert.strictEqual(tree[0].json_metadata, '{"app":"test"}', "object metadata becomes a string");
assert.strictEqual(tree[2].json_metadata, '{"app":"str"}', "string metadata is left alone");
assert.strictEqual(tree[0].total_payout_value, "0.010 HBD", "author payout fills total payout");
assert.strictEqual(tree[2].total_payout_value, "1.000 HBD", "an existing total payout wins");

const noSpam = (posts: any[]) => posts.filter((p) => p.author !== "spam");
const filtered = discussionToReplies(map, "root", "p", noSpam);
assert.deepStrictEqual(filtered.map((r) => r.permlink), ["a1", "a2"], "filter applies at the top");
assert.deepStrictEqual(
  (filtered[0].replies[0] as any).replies.map((r: any) => r.permlink),
  ["c1"],
  "filter applies at every level"
);

assert.deepStrictEqual(
  discussionToReplies({ ...map, "root/p": post("root", "p", ["gone/x", "a/a2"]) }, "root", "p")
    .map((r) => r.permlink),
  ["a2"],
  "keys missing from the map are skipped"
);
assert.throws(() => discussionToReplies({}, "root", "p"), "a missing root throws so the hook falls back");
assert.throws(() => discussionToReplies(null, "root", "p"));

assert.strictEqual(votedBy(tree[0], "Carol"), true, "a voter sees the heart filled");
assert.strictEqual(votedBy(tree[0], "dave"), false);
assert.strictEqual(votedBy(tree[0], null), false, "no user, no heart");

console.log("discussionTree tests passed");
