import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authLimiter, getClientIP } from "@/lib/utils/rate-limiter";

const PER_ADDRESS_LIMIT = 5;
const PER_ADDRESS_WINDOW_MS = 15 * 60 * 1000;

/**
 * True when another login email to `identifier` should be refused. The per-IP
 * check is in memory (a speed bump); the per-address check counts rows in
 * userbase_magic_links, so it holds across instances.
 */
export async function emailSendLimited(
  request: NextRequest,
  supabase: SupabaseClient,
  identifier: string
): Promise<boolean> {
  if (!authLimiter.check(getClientIP(request)).allowed) return true;
  const since = new Date(Date.now() - PER_ADDRESS_WINDOW_MS).toISOString();
  const { count, error } = await supabase
    .from("userbase_magic_links")
    .select("id", { count: "exact", head: true })
    .eq("identifier", identifier)
    .gte("created_at", since);
  if (error) {
    console.error("Login email limit check failed:", error.message);
    return false;
  }
  return (count ?? 0) >= PER_ADDRESS_LIMIT;
}
