import { NextRequest, NextResponse } from "next/server";

const PIXBEE_BASE =
  process.env.PIXBEE_ENDPOINT ||
  process.env.NEXT_PUBLIC_PIXBEE_ENDPOINT ||
  "https://aphid-glowing-fish.ngrok-free.app";

const NGROK_HEADERS = {
  "ngrok-skip-browser-warning": "69420",
  "Content-Type": "application/json",
};

/**
 * Forwards to PIXBee and returns its JSON. A non-JSON answer (offline tunnel, ngrok
 * HTML page), a network error or a timeout becomes a 502 with a JSON error, so the
 * wallet can show "PIX unavailable" instead of a 500.
 */
async function proxy(path: string, init: RequestInit = {}) {
  try {
    const response = await fetch(`${PIXBEE_BASE}/${path}`, {
      ...init,
      headers: NGROK_HEADERS,
      signal: AbortSignal.timeout(10_000),
    });
    const text = await response.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      console.error(`PIXBee /${path}: ${response.status}, not JSON: ${text.slice(0, 80)}`);
      return NextResponse.json({ error: "PIX service unavailable" }, { status: 502 });
    }
    if (!response.ok) {
      return NextResponse.json(
        { error: `PIXBee error: ${response.status}` },
        { status: response.status }
      );
    }
    return NextResponse.json(data);
  } catch (error: any) {
    console.error(`PIXBee /${path}:`, error?.message);
    return NextResponse.json({ error: "PIX service unavailable" }, { status: 502 });
  }
}

/**
 * GET /api/pix?path=skatebank
 * POST /api/pix?path=simulatehbd2pix  (or simulatehive2pix)
 *
 * Server-side proxy for the PIXBee/SkateBank server to avoid CORS issues.
 */
export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path") || "skatebank";
  return proxy(path);
}

export async function POST(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path") || "simulatehbd2pix";
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  return proxy(path, { method: "POST", body: JSON.stringify(body) });
}
