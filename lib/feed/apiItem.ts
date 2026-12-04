/**
 * Reply count from an api.skatehive.app feed item. The v2 API sends a number;
 * an older shape sent the replies themselves, so accept both.
 */
export function apiChildrenCount(children: unknown): number {
  if (Array.isArray(children)) return children.length;
  const n = Number(children);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
