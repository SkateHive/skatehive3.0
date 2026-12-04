/**
 * Browser microbatching in callHiveApi: big bursts are split into batches of
 * at most MAX_BATCH_SIZE, and every caller still gets its own result.
 * Run with tsx: npx tsx lib/hive/__tests__/clientProxyBatch.test.ts
 */
import assert from "node:assert";

(globalThis as any).window = {}; // take the browser path

const sent: unknown[] = [];
globalThis.fetch = (async (_url: string, init?: { body?: string }) => {
  const body = JSON.parse(init?.body ?? "null");
  sent.push(body);
  const reqs = Array.isArray(body) ? body : [body];
  const res = reqs.map((r: any) => ({ jsonrpc: "2.0", id: r.id, result: r.params }));
  return new Response(JSON.stringify(Array.isArray(body) ? res.reverse() : res[0]));
}) as typeof fetch;

async function main() {
  const { callHiveApi, MAX_BATCH_SIZE } = await import("../client-proxy");
  assert.strictEqual(MAX_BATCH_SIZE, 50);

  const results = await Promise.all(
    Array.from({ length: 120 }, (_, i) => callHiveApi("condenser_api.get_content", ["a", `p${i}`]))
  );
  const sizes = sent.map((b) => (Array.isArray(b) ? b.length : 1));
  assert.deepStrictEqual(sizes, [50, 50, 20], "120 calls go out as 50 + 50 + 20");
  results.forEach((r, i) => assert.deepStrictEqual(r, ["a", `p${i}`], `caller ${i} gets its own result`));

  sent.length = 0;
  assert.deepStrictEqual(await callHiveApi("m", [1]), [1], "a lone call still works");
  assert.strictEqual(sent.length, 1);
  assert.ok(!Array.isArray(sent[0]), "a lone call is sent unbatched");

  console.log("clientProxyBatch: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
