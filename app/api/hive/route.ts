/**
 * Hive API Proxy
 *
 * Proxies requests to Hive RPC nodes to avoid CORS issues.
 * Falls back through multiple nodes if the primary is down.
 */

import { NextRequest, NextResponse } from "next/server";
import { HIVE_NODES } from "@/lib/hive/nodes";

const FETCH_TIMEOUT = 8_000; // 8s per node
// Total wall-time cap across all nodes: with six nodes the per-node timeout
// alone could keep this (billed) function alive ~48 s when every node stalls.
const TOTAL_BUDGET_MS = 12_000;

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const payload = JSON.stringify(body);
  let lastError: string | null = null;
  const deadline = Date.now() + TOTAL_BUDGET_MS;

  for (const node of HIVE_NODES) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      lastError = lastError ?? "total budget exhausted";
      break;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(FETCH_TIMEOUT, remaining));
    try {

      const response = await fetch(node, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        signal: controller.signal,
      });

      // Check content-type before parsing — some nodes return HTML error pages
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        lastError = `${node} returned ${response.status} (${contentType})`;
        continue;
      }

      if (!response.ok) {
        lastError = `${node} returned ${response.status}`;
        continue;
      }

      const data = await response.json();
      return NextResponse.json(data);
    } catch (err: any) {
      lastError = `${node}: ${err?.name === "AbortError" ? "timeout" : err?.message}`;
      continue;
    } finally {
      // Cleared only after the body is read, so a node that sends headers and
      // then stalls on the body is still cut off by the budget.
      clearTimeout(timeout);
    }
  }

  console.error("[Hive proxy] All nodes failed. Last:", lastError);
  return NextResponse.json(
    { error: "All Hive nodes unavailable" },
    { status: 502 }
  );
}
