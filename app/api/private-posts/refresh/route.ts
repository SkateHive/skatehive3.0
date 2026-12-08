import { revalidatePath, revalidateTag } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";

import HiveClient from "@/lib/hive/hiveclient";
import { isPrivatePost, PREFIX } from "@/lib/hive/privatePost";
import { apiLimiter, getClientIP } from "@/lib/utils/rate-limiter";

function cors(request: NextRequest): HeadersInit | null {
  const origin = request.headers.get("origin");
  if (!origin || (origin !== request.nextUrl.origin &&
    origin !== "https://skatehive-magpost-locker.vercel.app")) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

export function OPTIONS(request: NextRequest) {
  const headers = cors(request);
  return new Response(null, { status: headers ? 204 : 403, headers: headers ?? {} });
}

export async function POST(request: NextRequest) {
  const headers = cors(request);
  if (!headers) return new Response(null, { status: 403 });
  const reply = (status: number, message: string) => NextResponse.json({ message }, { status, headers });
  if (!apiLimiter.check(getClientIP(request)).allowed) return reply(429, "Try again shortly.");
  let input;
  try { input = await request.json(); } catch { return reply(400, "Invalid JSON."); }
  const { author, permlink } = input ?? {};
  if (typeof author !== "string" || !/^[a-z][a-z0-9.-]{2,15}$/.test(author) ||
      typeof permlink !== "string" || !/^[a-z0-9-]{1,255}$/.test(permlink)) {
    return reply(400, "Invalid post.");
  }
  try {
    const current = await HiveClient.database.call("get_content", [author, permlink]);
    if (current?.author !== author || current.permlink !== permlink ||
        !isPrivatePost(current.json_metadata) || !current.body?.startsWith(PREFIX)) {
      return reply(409, "Hive has not confirmed this private revision yet.");
    }
  } catch {
    return reply(503, "Could not verify the Hive revision.");
  }

  revalidateTag(`hive-og:${author}/${permlink}`.slice(0, 256));
  for (const handle of [author, "@" + author]) {
    revalidatePath(`/spot/${handle}/${permlink}`);
    revalidatePath(`/api/og/spot/${handle}/${permlink}`);
    revalidatePath(`/post/${handle}/${permlink}`);
    revalidatePath(`/embed/${handle}/${permlink}`);
    revalidatePath(`/embed/${handle}/${permlink}/player`);
    revalidatePath(`/api/og/post/${handle}/${permlink}`);
    revalidatePath(`/user/${handle}/snap/${permlink}`);
  }
  revalidatePath("/feed.xml");
  return reply(200, "Updated the SkateHive previews.");
}
