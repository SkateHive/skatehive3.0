/**
 * Reads the answer of `bridge.unread_notifications` ({ lastread, unread }).
 * Hivemind keeps the last-read date, so one call under 1 KB replaces scanning
 * the account history (up to several 1000-op pages) and fetching 100
 * notifications just to count them. Returns null when the answer is unusable,
 * so the caller can fall back to the history scan.
 */
export function parseUnreadNotifications(
  result: unknown
): { lastRead: string; unread: number } | null {
  const r = result as { lastread?: unknown; unread?: unknown } | null;
  if (typeof r?.lastread !== "string" || typeof r.unread !== "number") return null;
  return { lastRead: r.lastread, unread: r.unread };
}
