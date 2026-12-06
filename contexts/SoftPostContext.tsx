"use client";

import React, { useMemo } from "react";
import { Discussion } from "@hiveio/dhive";
import {
  useSoftPostOverlays,
  SoftPostOverlay,
  SoftPostContext,
} from "@/hooks/useSoftPostOverlay";
import { extractSafeUser } from "@/lib/userbase/safeUserMetadata";
import { softPostFromFeed, type FeedSoftPostFields } from "@/lib/feed/apiItem";

// Re-export for convenience
export { SoftPostContext };

export function useSoftPostContext() {
  const context = React.useContext(SoftPostContext);
  return context ?? { getPost: () => null };
}

interface SoftPostProviderProps {
  posts: Array<{ author: string; permlink: string; json_metadata?: string }> | Discussion[];
  children: React.ReactNode;
}

/**
 * Provider that fetches soft post overlays for a list of posts in a single batch request.
 * Use this at the list level (SnapList, PostList, etc.) to avoid N+1 API calls.
 *
 * @example
 * <SoftPostProvider posts={comments}>
 *   {comments.map(c => <Snap key={c.permlink} discussion={c} />)}
 * </SoftPostProvider>
 */
export function SoftPostProvider({ posts, children }: SoftPostProviderProps) {
  // Normalize posts to the format expected by useSoftPostOverlays. Only posts
  // carrying a safe_user hash can be soft posts (the API de-aliases the same
  // way), so pages without one skip the lookup entirely.
  const normalizedPosts = useMemo(() => {
    return posts
      .map((p) => ({
        author: "author" in p ? p.author : "",
        permlink: "permlink" in p ? p.permlink : "",
        safe_user:
          "json_metadata" in p
            ? extractSafeUser(p.json_metadata)
            : null,
      }))
      .filter((p) => p.author && p.permlink && p.safe_user);
  }, [posts]);

  // Overlays the feed API already sent (is_soft_post / soft_post_*), shown
  // until the lookup below fills in the user id.
  const feedOverlays = useMemo(() => {
    const map: Record<string, SoftPostOverlay> = {};
    for (const p of posts) {
      const overlay = softPostFromFeed(p as FeedSoftPostFields & { author?: string; permlink?: string });
      if (overlay) map[`${overlay.author}/${overlay.permlink}`] = overlay;
    }
    return map;
  }, [posts]);

  // Fetch all soft post overlays in a single batch
  const overlays = useSoftPostOverlays(normalizedPosts);

  // Create lookup function
  const getPost = useMemo(() => {
    return (author: string, permlink: string): SoftPostOverlay | null => {
      if (!author || !permlink) return null;
      const key = `${author.trim()}/${permlink.trim()}`;
      return overlays[key] ?? feedOverlays[key] ?? null;
    };
  }, [overlays, feedOverlays]);

  const value = useMemo(() => ({ getPost }), [getPost]);

  return (
    <SoftPostContext.Provider value={value}>
      {children}
    </SoftPostContext.Provider>
  );
}

export default SoftPostProvider;
