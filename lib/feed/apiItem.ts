import type { Discussion } from "@hiveio/dhive";
import type { SoftPostOverlay } from "@/hooks/useSoftPostOverlay";

/**
 * Reply count from an api.skatehive.app feed item. The v2 API sends a number;
 * an older shape sent the replies themselves, so accept both.
 */
export function apiChildrenCount(children: unknown): number {
  if (Array.isArray(children)) return children.length;
  const n = Number(children);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}


export const FEED_PAGE_SIZE = 10;

export function feedPageUrl(page: number): string {
  return `https://api.skatehive.app/api/v2/feed?limit=${FEED_PAGE_SIZE}&page=${page}`;
}

/** Soft-post fields the feed API adds to lite-user posts it has de-aliased. */
export interface FeedSoftPostFields {
  is_soft_post?: boolean;
  soft_post_author?: string;
  soft_post_display_name?: string | null;
  soft_post_avatar?: string | null;
}

export type FeedDiscussion = Discussion & FeedSoftPostFields;

/** Convert an api.skatehive.app feed item to the Discussion shape the feed renders. */
export function apiItemToDiscussion(apiData: any): FeedDiscussion {
  return {
    body: apiData.body || '',
    author: apiData.author || '',
    permlink: apiData.permlink || '',
    parent_author: apiData.parent_author || '',
    parent_permlink: apiData.parent_permlink || '',
    created: apiData.created || '',
    cashout_time: apiData.cashout_time || '',
    last_payout: apiData.last_payout || '',
    category: apiData.category || '',
    pending_payout_value: apiData.pending_payout_value || '',
    author_rewards: apiData.author_rewards || '',
    total_payout_value: apiData.total_payout_value || '',
    curator_payout_value: apiData.curator_payout_value || '',
    beneficiaries: apiData.beneficiaries || [],
    max_accepted_payout: apiData.max_accepted_payout || '',
    percent_hbd: apiData.percent_hbd || 0,
    allow_votes: apiData.allow_votes || true,
    allow_curation_rewards: apiData.allow_curation_rewards || true,
    net_rshares: apiData.net_rshares || '',
    total_vote_weight: apiData.total_vote_weight || 0,
    title: '',
    abs_rshares: '',
    children: apiChildrenCount(apiData.children),
    reblogged_by: [],
    replies: [],
    vote_rshares: '',
    json_metadata: JSON.stringify(apiData.post_json_metadata || {}),
    author_reputation: parseFloat(apiData.reputation || 0),
    active_votes: apiData.votes?.map((vote: any) => ({
      percent: vote.percent || (vote.weight ? vote.weight / 100 : 0), // Use API percent or calculate from weight
      reputation: 0,
      rshares: vote.rshares,
      time: vote.timestamp,
      voter: vote.voter,
      weight: vote.weight
    })) || [],
    url: '',
    root_title: '',
    total_pending_payout_value: '',
    promoted: '',
    body_length: '',
    id: 0,
    last_update: '',
    active: '',
    depth: 0,
    children_abs_rshares: '',
    max_cashout_time: '',
    reward_weight: 0,
    net_votes: 0,
    root_comment: 0,
    allow_replies: true,
    ...(apiData.is_soft_post
      ? {
          is_soft_post: true,
          soft_post_author: apiData.soft_post_author,
          soft_post_display_name: apiData.soft_post_display_name ?? null,
          soft_post_avatar: apiData.soft_post_avatar ?? null,
        }
      : {}),
  } as FeedDiscussion;
}

/**
 * Overlay built from the soft-post fields the feed already sent, so the card
 * shows the lite user from the first paint. The feed does not send the user
 * id (needed to delete or sponsor), so the soft-posts lookup still fills it in.
 */
export function softPostFromFeed(post: FeedSoftPostFields & { author?: string; permlink?: string }): SoftPostOverlay | null {
  if (!post.is_soft_post || !post.author || !post.permlink) return null;
  return {
    author: post.author,
    permlink: post.permlink,
    user: {
      id: "", // unknown until the soft-posts lookup answers; falsy on purpose
      handle: post.soft_post_author || null,
      display_name: post.soft_post_display_name ?? null,
      avatar_url: post.soft_post_avatar ?? null,
    },
  };
}
