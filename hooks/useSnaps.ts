import HiveClient from '@/lib/hive/hiveclient';
import { Discussion } from '@hiveio/dhive';
import { useState, useEffect, useRef } from 'react';
import { HIVE_CONFIG } from '@/config/app.config';
import { fetchFeedPage, loadWithFallback } from '@/lib/feed/feedApiFallback';
import { FEED_PAGE_SIZE } from '@/lib/feed/apiItem';

interface lastContainerInfo {
  permlink: string;
  date: string;
}

/**
 * @param initialSnaps page 1 fetched on the server (ISR). When given, the hook
 * starts from it instead of requesting page 1 again.
 */
export const useSnaps = (initialSnaps?: Discussion[] | null) => {
  // Data source priority: 1 = API first, 2 = Hive blockchain first

  const lastContainerRef = useRef<lastContainerInfo | null>(null); // Use useRef for last container
  const fetchedPermlinksRef = useRef<Set<string>>(new Set()); // Track fetched permlinks
  const [currentPage, setCurrentPage] = useState(1);
  const [comments, setComments] = useState<Discussion[]>(initialSnaps ?? []);
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(!initialSnaps || initialSnaps.length >= FEED_PAGE_SIZE);
  const prefetchRef = useRef(new Map<number, Promise<Discussion[] | null>>());

  const pageMinSize = FEED_PAGE_SIZE;


  // Filter comments by the target tag
  function filterCommentsByTag(comments: Discussion[], targetTag: string): Discussion[] {
    return comments.filter((commentItem) => {
      try {
        if (!commentItem.json_metadata) {
          return false; // Skip if json_metadata is empty
        }
        const metadata = JSON.parse(commentItem.json_metadata);
        const tags = metadata.tags || [];
        return tags.includes(targetTag);
      } catch (error) {
        console.error('Error parsing JSON metadata for comment:', commentItem, error);
        return false; // Exclude comments with invalid JSON
      }
    });
  }

  // Fetch comments with a minimum size (blockchain fallback)
  async function getMoreSnaps(): Promise<Discussion[]> {
    const tag = HIVE_CONFIG.COMMUNITY_TAG;
    const author = HIVE_CONFIG.THREADS.AUTHOR;
    const limit = 3;
    const allFilteredComments: Discussion[] = [];

    let hasMoreData = true;
    let permlink = lastContainerRef.current?.permlink || "";
    let date = lastContainerRef.current?.date || new Date().toISOString();

    while (allFilteredComments.length < pageMinSize && hasMoreData) {
      const result = await HiveClient.database.call('get_discussions_by_author_before_date', [
        author,
        permlink,
        date,
        limit,
      ]);

      if (!result.length) {
        hasMoreData = false;
        break;
      }

      // Parallelize reply fetches instead of sequential
      const replyPromises = result.map((resultItem: any) =>
        HiveClient.database.call("get_content_replies", [
          author,
          resultItem.permlink,
        ]) as Promise<Discussion[]>
      );
      const allReplies = await Promise.all(replyPromises);

      for (let i = 0; i < result.length; i++) {
        const resultItem = result[i];
        const comments = allReplies[i];
        const filteredComments = filterCommentsByTag(comments, tag);
        allFilteredComments.push(...filteredComments);
        fetchedPermlinksRef.current.add(resultItem.permlink);
        permlink = resultItem.permlink;
        date = resultItem.created;
      }
    }

    lastContainerRef.current = { permlink, date };
    return allFilteredComments;
  }


  // One page from the feed API, or null when the API answers with an error.
  // Uses the copy prefetched when the previous page arrived, if it succeeded.
  async function fetchFromNewApi(): Promise<Discussion[] | null> {
    const prefetched = prefetchRef.current.get(currentPage);
    prefetchRef.current.delete(currentPage);
    const ready = prefetched ? await prefetched.catch(() => null) : null;
    return ready ?? fetchFeedPage(currentPage);
  }

  // Warm the next page (api.skatehive.app, CDN cached) so "load more" is instant.
  function prefetchPage(page: number) {
    if (prefetchRef.current.has(page)) return;
    const request = fetchFeedPage(page);
    request.catch(() => {}); // a failed prefetch just means a normal fetch later
    prefetchRef.current.set(page, request);
  }

  // Append snaps, skipping permlinks already in the list
  function addSnaps(newSnaps: Discussion[]) {
    setComments((prevPosts) => {
      const existingPermlinks = new Set(prevPosts.map((post) => post.permlink));
      const uniqueSnaps = newSnaps.filter((snap) => !existingPermlinks.has(snap.permlink));
      return uniqueSnaps.length ? [...prevPosts, ...uniqueSnaps] : prevPosts;
    });
  }

  // Fetch posts when `currentPage` changes
  useEffect(() => {
    if (currentPage === 1 && initialSnaps) {
      // The ISR copy can be minutes old: pick up newer posts in the background.
      fetchFeedPage(1).then((fresh) => fresh && addSnaps(fresh)).catch(() => {});
      if (hasMore) prefetchPage(2);
      return;
    }

    const fetchPosts = async () => {
      setIsLoading(true);
      try {
        let newSnaps: Discussion[] = [];

        // API first in all environments (faster), blockchain fallback
        try {
          newSnaps = await loadWithFallback(fetchFromNewApi, getMoreSnaps, (reason) =>
            console.warn('API fetch failed, falling back to Hive blockchain:', reason)
          );
        } catch (hiveError) {
          console.error('Both API and Hive blockchain fetch methods failed:', hiveError);
          return;
        }

        // console.dir(newSnaps)
        if (newSnaps.length < pageMinSize) {
          setHasMore(false); // No more items to fetch
        } else {
          prefetchPage(currentPage + 1);
        }

        addSnaps(newSnaps);
      } catch (err) {
        console.error('Error fetching posts:', err);
      } finally {
        setIsLoading(false);
      }
    };

    fetchPosts();
  }, [currentPage]);

  // Load the next page
  const loadNextPage = () => {
    if (!isLoading && hasMore) {
      setCurrentPage((prevPage) => prevPage + 1);
    }
  };

  return { comments, isLoading, loadNextPage, hasMore, currentPage };
};
