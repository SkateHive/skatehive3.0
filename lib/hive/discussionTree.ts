import type { Discussion } from "@hiveio/dhive";

/**
 * The reply tree of `author/permlink` from one `bridge.get_discussion` result:
 * a map of "author/permlink" -> post, where each post lists its replies' keys
 * in chain order. `keep` filters every level, as the old per-level fetch did.
 * Throws when the root is missing, so the caller can fall back.
 */
export function discussionToReplies(
  discussion: Record<string, any> | null | undefined,
  author: string,
  permlink: string,
  keep: (posts: any[]) => any[] = (posts) => posts
): Discussion[] {
  const root = discussion?.[`${author}/${permlink}`];
  if (!root || !Array.isArray(root.replies)) {
    throw new Error(`get_discussion has no ${author}/${permlink}`);
  }

  const build = (keys: string[]): Discussion[] =>
    keep(keys.map((key) => discussion![key]).filter(Boolean)).map((post) => ({
      ...post,
      // The condenser shapes the components already read.
      json_metadata:
        typeof post.json_metadata === "string"
          ? post.json_metadata
          : JSON.stringify(post.json_metadata ?? {}),
      total_payout_value: post.total_payout_value ?? post.author_payout_value ?? "0.000 HBD",
      replies: build(post.replies ?? []),
    }));

  return build(root.replies);
}

/** True when `user` has a vote on the post, as Snap decides its own voted state. */
export function votedBy(post: { active_votes?: { voter?: string }[] }, user?: string | null) {
  const name = user?.toLowerCase();
  return !!name && !!post.active_votes?.some((v) => v.voter?.toLowerCase() === name);
}
