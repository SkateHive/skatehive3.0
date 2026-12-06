/**
 * Loads posts with `bridge.get_post`, collecting the calls made within a short
 * window into one JSON-RPC batch. The batch goes straight from the browser to
 * a Hive node (free), not through the /api/hive proxy (a paid Vercel function),
 * and moves to the next node in HIVE_NODES when one fails. Posts are cached
 * until clearPostCache(), so a parent shared by several notifications loads once.
 */
import type { Discussion } from "@hiveio/dhive";
import { HIVE_NODES } from "@/lib/hive/nodes";

const BATCH_WINDOW_MS = 30;
const MAX_BATCH_SIZE = 50;
const NODE_TIMEOUT_MS = 5000;

interface RpcResponse {
  id?: unknown;
  result?: unknown;
  error?: { message?: string };
}

/** One entry per request id 0..count-1: the result, or an Error for that call. */
export function resultsById(responses: RpcResponse[], count: number): unknown[] {
  const byId = new Map<unknown, RpcResponse>(responses.map((r) => [r?.id, r]));
  return Array.from({ length: count }, (_, id) => {
    const r = byId.get(id);
    if (!r) return new Error("Missing response in batch");
    if (r.error) return new Error(r.error.message || "Hive API error");
    if (!r.result) return new Error("Post not found");
    return r.result;
  });
}

interface Pending {
  author: string;
  permlink: string;
  resolve: (post: Discussion) => void;
  reject: (err: Error) => void;
}

const cache = new Map<string, Promise<Discussion>>();
let queue: Pending[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

async function postBatch(body: unknown[]): Promise<RpcResponse[]> {
  let lastError: unknown;
  for (const node of HIVE_NODES) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), NODE_TIMEOUT_MS);
    try {
      const res = await fetch(node, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const data = await res.json();
      if (Array.isArray(data)) return data;
      lastError = new Error(`Bad batch response from ${node}`);
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError;
}

async function flush() {
  const batch = queue;
  queue = [];
  timer = null;
  try {
    const responses = await postBatch(
      batch.map(({ author, permlink }, id) => ({
        jsonrpc: "2.0",
        id,
        method: "bridge.get_post",
        params: { author, permlink },
      }))
    );
    resultsById(responses, batch.length).forEach((r, i) =>
      r instanceof Error ? batch[i].reject(r) : batch[i].resolve(r as Discussion)
    );
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    batch.forEach((p) => p.reject(error));
  }
}

/** Drops cached posts, so votes cast since the last visit show up. */
export function clearPostCache() {
  cache.clear();
}

export function loadPost(author: string, permlink: string): Promise<Discussion> {
  const key = `${author}/${permlink}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const promise = new Promise<Discussion>((resolve, reject) => {
    queue.push({ author, permlink, resolve, reject });
    if (queue.length >= MAX_BATCH_SIZE) {
      if (timer) clearTimeout(timer);
      void flush();
    } else if (!timer) {
      timer = setTimeout(flush, BATCH_WINDOW_MS);
    }
  });
  // A failed load is not cached, so the next view can try again.
  promise.catch(() => cache.delete(key));
  cache.set(key, promise);
  return promise;
}
