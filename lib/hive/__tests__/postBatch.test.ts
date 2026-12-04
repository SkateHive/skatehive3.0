/**
 * loadPost: posts asked for together go out as one batch straight to a Hive
 * node (never /api/hive), each caller gets its own post, a dead node moves the
 * batch to the next one, and repeats are served from the cache.
 * Run with tsx: npx tsx lib/hive/__tests__/postBatch.test.ts
 */
import assert from "node:assert";
import { HIVE_NODES } from "../nodes";

const sent: { url: string; body: any }[] = [];
let deadNode = "";
globalThis.fetch = (async (url: string, init?: { body?: string }) => {
  const body = JSON.parse(init?.body ?? "null");
  sent.push({ url, body });
  if (url === deadNode) throw new Error("connect timeout");
  const res = body.map((r: any) =>
    r.params.permlink === "gone"
      ? { jsonrpc: "2.0", id: r.id, error: { message: "Post gone/gone was deleted." } }
      : { jsonrpc: "2.0", id: r.id, result: { ...r.params, body: "b" } }
  );
  return new Response(JSON.stringify(res.reverse()));
}) as typeof fetch;

async function main() {
  const { loadPost, resultsById, clearPostCache } = await import("../postBatch");

  assert.deepStrictEqual(
    resultsById([{ id: 1, result: "b" }, { id: 0, result: "a" }], 2),
    ["a", "b"],
    "responses are matched by id, not position"
  );
  const [missing, failed, empty] = resultsById(
    [{ id: 1, error: { message: "boom" } }, { id: 2, result: null }],
    3
  ) as Error[];
  assert.ok(missing instanceof Error && failed.message === "boom" && empty instanceof Error);

  deadNode = HIVE_NODES[0];
  const posts = await Promise.all(
    ["p1", "p2", "p3"].map((p) => loadPost("alice", p))
  );
  assert.deepStrictEqual(posts.map((p) => p.permlink), ["p1", "p2", "p3"]);
  assert.deepStrictEqual(
    sent.map((s) => s.url),
    [HIVE_NODES[0], HIVE_NODES[1]],
    "one batch, retried on the next node"
  );
  assert.ok(sent.every((s) => !s.url.includes("/api/hive")), "never the paid proxy");
  assert.strictEqual(sent[1].body.length, 3);
  assert.strictEqual(sent[1].body[0].method, "bridge.get_post");

  sent.length = 0;
  deadNode = "";
  await loadPost("alice", "p2");
  assert.strictEqual(sent.length, 0, "a loaded post comes from the cache");
  clearPostCache();
  await loadPost("alice", "p2");
  assert.strictEqual(sent.length, 1, "clearPostCache forces a fresh load");
  sent.length = 0;

  await assert.rejects(loadPost("gone", "gone"), /deleted/);
  await assert.rejects(loadPost("gone", "gone"), /deleted/);
  assert.strictEqual(sent.length, 2, "a failed post is not cached");

  console.log("postBatch: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
