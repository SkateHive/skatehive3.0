import crypto from "crypto";

/** Constant-time string comparison (hashes first so lengths always match). */
export function tokensMatch(a: string, b: string): boolean {
  const aHash = crypto.createHash("sha256").update(a).digest();
  const bHash = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

export type InternalAuthResult = "ok" | "unauthorized" | "not_configured";

/**
 * Server-to-server auth for internal routes. Accepts either
 *   x-userbase-token: <USERBASE_INTERNAL_TOKEN>, or
 *   Authorization: Bearer <CRON_SECRET>.
 * Fails closed: with neither secret configured nothing is authorized.
 */
export function checkInternalAuth(request: Request): InternalAuthResult {
  const internalToken = process.env.USERBASE_INTERNAL_TOKEN;
  const cronSecret = process.env.CRON_SECRET;
  if (!internalToken && !cronSecret) return "not_configured";
  if (internalToken) {
    const token = request.headers.get("x-userbase-token") ?? "";
    if (token && tokensMatch(internalToken, token)) return "ok";
  }
  if (cronSecret) {
    const auth = request.headers.get("authorization") ?? "";
    const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (bearer && tokensMatch(cronSecret, bearer)) return "ok";
  }
  return "unauthorized";
}

/** Headers for calling another internal route from the server. */
export function internalAuthHeaders(): Record<string, string> {
  const internalToken = process.env.USERBASE_INTERNAL_TOKEN;
  if (internalToken) return { "x-userbase-token": internalToken };
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) return { authorization: `Bearer ${cronSecret}` };
  return {};
}
