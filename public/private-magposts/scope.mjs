// A Snap is a direct reply to a daily Peak Snaps container, not a reply to another skater.
export function inScope(post, kind) {
  if (kind === "snaps") return post.parent_author === "peak.snaps" &&
    /^snap-container-[a-z0-9-]+$/.test(post.parent_permlink) && Number(post.depth) === 1;
  return !post.parent_author && !post.depth;
}
