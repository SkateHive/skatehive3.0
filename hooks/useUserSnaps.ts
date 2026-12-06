"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { Discussion } from '@hiveio/dhive';
import { inScope } from "@/public/private-magposts/scope.mjs";
import { hasPrivateContent } from "@/lib/hive/privatePostPreview";
import HiveClient from '@/lib/hive/hiveclient';
import { validateHiveUsernameFormat } from '@/lib/utils/hiveAccountUtils';
import { filterAutoComments } from '@/lib/utils/postUtils';
import {
    SNAP_PAGE_SIZE,
    fetchUserSnapsPage,
    isSnap,
    parseUserSnapsPage,
} from '@/lib/profile/userSnapsFeed';


const log = (...args: any[]) => {
    // Toggle here if you want to silence logs
    // return;
    console.info('[Snaps]', ...args);
};

export default function useUserSnaps(username: string) {
    const [snaps, setSnaps] = useState<Discussion[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [hasMore, setHasMore] = useState(true);
    const fetchedPermlinksRef = useRef<Set<string>>(new Set());
    const initialLoadDoneRef = useRef<boolean>(false);
    const cursorRef = useRef<{ startPermlink: string; beforeDate: string } | null>(null);
    const apiPageRef = useRef<number>(1);
    // Bumped when a new initial load starts. In-flight fetches from a
    // previous run (React Strict Mode remounts the effect) must not mark
    // permlinks fetched or advance the cursor after the new run resets them,
    // or the snap the URL asked for gets dropped and the grid falls back to
    // unrelated Hive posts.
    const requestIdRef = useRef(0);

    const resetSnaps = useCallback(() => {
        setSnaps([]);
        setHasMore(true);
        fetchedPermlinksRef.current.clear();
        initialLoadDoneRef.current = false;
        cursorRef.current = null;
        apiPageRef.current = 1;
    }, []);

    // Extract media URLs from snap body content
    const extractMediaFromSnap = (snap: Discussion) => {
        try {
            if (hasPrivateContent(snap)) return { images: [], videos: [], hasMedia: false };
            const body = snap.body || '';
            const allImages: string[] = [];
            const allVideos: string[] = [];

            // 1. Extract URLs from markdown image syntax ![alt](url) → Images
            const markdownImagePattern = /!\[.*?\]\(([^\)]+)\)/gi;
            let match;
            while ((match = markdownImagePattern.exec(body)) !== null) {
                allImages.push(match[1]);
            }

            // 2. Extract src from iframes → Videos
            const iframeSrcPattern = /<iframe[^>]+src=["']([^"']+)["'][^>]*>/gi;
            while ((match = iframeSrcPattern.exec(body)) !== null) {
                allVideos.push(match[1]);
            }

            // 3. Extract media from json_metadata.image
            try {
                const metadata = JSON.parse(snap.json_metadata || '{}');
                const mdImages = Array.isArray(metadata.image)
                    ? metadata.image
                    : (typeof metadata.image === 'string' ? [metadata.image] : []);
                allImages.push(...mdImages);
            } catch {}

            // 4. Extract direct media URLs in body (avoid markdown duplicates and trailing punctuation)
            const cleanedBody = body
                // remove markdown image/link patterns so we don't double-capture
                .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
                .replace(/\[[^\]]*\]\([^)]*\)/g, '');
            const directMediaPattern = /(https?:\/\/[^\s)"']+\.(?:png|jpe?g|gif|webp|mp4|mov|m4v|m3u8))(?=$|\s|[)"'])/gi;
            while ((match = directMediaPattern.exec(cleanedBody)) !== null) {
                const url = match[1];
                if (/\.(mp4|mov|m4v|m3u8)$/i.test(url)) {
                    allVideos.push(url);
                } else {
                    allImages.push(url);
                }
            }

            // Deduplicate and ensure proper URLs
            const uniqueImages = [...new Set(allImages)].map(url =>
                url.startsWith('http') ? url : `https://${url}`
            );
            const uniqueVideos = [...new Set(allVideos)].map(url =>
                url.startsWith('http') ? url : `https://${url}`
            );

            return {
                images: uniqueImages,
                videos: uniqueVideos,
                hasMedia: uniqueImages.length > 0 || uniqueVideos.length > 0
            };
        } catch (error) {
            return { images: [], videos: [], hasMedia: false };
        }
    };

    const belongsInGrid = (snap: Discussion) => hasPrivateContent(snap) || extractMediaFromSnap(snap).hasMedia;

    const fetchUserSnapsFromHive = async (username: string, requestId: number): Promise<{ snaps: Discussion[]; exhausted: boolean; stale?: boolean }> => {
        try {
            const currentCursor = cursorRef.current || {
                startPermlink: '',
                beforeDate: new Date().toISOString().split('.')[0],
            };

            let accumulated: Discussion[] = [];
            let keepFetching = true;
            let guard = 0;

            while (keepFetching && guard < 10 && accumulated.length < SNAP_PAGE_SIZE) {
                const posts = await HiveClient.call('bridge', 'get_account_posts', {
                    sort: 'comments',
                    account: username,
                    start_author: currentCursor.startPermlink ? username : undefined,
                    start_permlink: currentCursor.startPermlink || undefined,
                    limit: SNAP_PAGE_SIZE,
                    observer: ''
                });

                guard += 1;

                if (requestId !== requestIdRef.current) {
                    return { snaps: [], exhausted: false, stale: true };
                }

                if (!posts.length) {
                    log('Hive: no posts returned', { cursor: currentCursor, guard });
                    keepFetching = false;
                    break;
                }

                const discussions: Discussion[] = posts.map((post: any) => ({
                    ...post,
                    json_metadata: typeof post.json_metadata === 'string'
                        ? post.json_metadata
                        : JSON.stringify(post.json_metadata || {})
                }));

                // A sealed private snap keeps only the container tag, not the community one.
                const mediaSnaps = discussions.filter((snap) => snap.author === username && (isSnap(snap) || hasPrivateContent(snap)) && inScope(snap, "snaps") && belongsInGrid(snap) && !fetchedPermlinksRef.current.has(snap.permlink));
                accumulated = [...accumulated, ...mediaSnaps];
                mediaSnaps.forEach((snap) => fetchedPermlinksRef.current.add(snap.permlink));

                log('Hive batch', {
                    guard,
                    posts: posts.length,
                    mediaSnaps: mediaSnaps.length,
                    accumulated: accumulated.length,
                });

                const lastPost = posts[posts.length - 1];
                currentCursor.startPermlink = lastPost?.permlink || currentCursor.startPermlink;
                currentCursor.beforeDate = (lastPost?.created && String(lastPost.created).split('.')[0]) || currentCursor.beforeDate;

                if (posts.length < SNAP_PAGE_SIZE) {
                    keepFetching = false;
                }
            }

            cursorRef.current = { ...currentCursor };
            const exhausted = !keepFetching;
            if (exhausted) {
                setHasMore(false);
            }
            return { snaps: accumulated, exhausted };
        } catch (error) {
            throw error;
        }
    };

    const fetchUserSnapsFromAPI = async (username: string, requestId: number): Promise<{ snaps: Discussion[]; exhausted: boolean; stale?: boolean }> => {
        // A page can hold only text snaps; keep paging (bounded) instead of
        // returning empty, which used to trigger the Hive fallback.
        for (let guard = 0; guard < 5; guard++) {
            const page = apiPageRef.current;
            const data = await fetchUserSnapsPage(username, page);
            if (requestId !== requestIdRef.current) {
                return { snaps: [], exhausted: false, stale: true };
            }
            const parsed = parseUserSnapsPage(data);
            if (!parsed) return { snaps: [], exhausted: true };

            const mediaSnaps = parsed.items.filter((snap) => belongsInGrid(snap) && !fetchedPermlinksRef.current.has(snap.permlink));
            mediaSnaps.forEach((snap) => fetchedPermlinksRef.current.add(snap.permlink));
            apiPageRef.current = page + 1;

            if (!parsed.hasNext) return { snaps: mediaSnaps, exhausted: true };
            if (mediaSnaps.length > 0) return { snaps: mediaSnaps, exhausted: false };
        }
        return { snaps: [], exhausted: false };
    };

    const fetchUserSnaps = useCallback(async (requestId: number): Promise<Discussion[]> => {
        log('fetchUserSnaps:start', {
            username,
            cursor: cursorRef.current,
            apiPage: apiPageRef.current,
            fetched: fetchedPermlinksRef.current.size,
        });
        // Validate username to prevent injection attacks
        if (!username || typeof username !== 'string') {
            return [];
        }

        // Validate username format using centralized validation
        const validation = validateHiveUsernameFormat(username);
        if (!validation.isValid) {
            return [];
        }

        try {
            let userSnaps: Discussion[] = [];
            let exhausted = false;

            // Try API method first
            try {
                const apiResult = await fetchUserSnapsFromAPI(username, requestId);
                if (apiResult.stale || requestId !== requestIdRef.current) return [];
                userSnaps = apiResult.snaps;
                exhausted = apiResult.exhausted;

            } catch (apiError) {
                // Fallback to Hive blockchain if API method fails
                try {
                    const hiveResult = await fetchUserSnapsFromHive(username, requestId);
                    if (hiveResult.stale || requestId !== requestIdRef.current) return [];
                    userSnaps = hiveResult.snaps;
                    exhausted = hiveResult.exhausted;
                } catch (hiveError) {
                    setHasMore(false);
                    return [];
                }
            }

            if (requestId !== requestIdRef.current) return [];

            if (exhausted) {
                setHasMore(false);
            }

            log('fetchUserSnaps:done', {
                returned: userSnaps.length,
                hasMore,
                exhausted,
                cursor: cursorRef.current,
            });
            return userSnaps;
        } catch (error) {
            setHasMore(false);
            return [];
        }
    }, [username]);

    const loadMoreSnaps = useCallback(async () => {
        if (isLoading || !hasMore) return;

        setIsLoading(true);
        try {
            const newSnaps = await fetchUserSnaps(requestIdRef.current);

            if (newSnaps.length === 0) {
                log('loadMoreSnaps: empty batch', {
                    hasMore,
                    cursor: cursorRef.current,
                    fetched: fetchedPermlinksRef.current.size,
                });
            } else {
                log('loadMoreSnaps: appending', { count: newSnaps.length });
                setSnaps(prevSnaps => {
                    const existingPermlinks = new Set(prevSnaps.map(snap => snap.permlink));
                    const uniqueSnaps = newSnaps.filter(snap => !existingPermlinks.has(snap.permlink));
                    return [...prevSnaps, ...uniqueSnaps];
                });
            }
        } catch (error) {
            setHasMore(false);
        } finally {
            setIsLoading(false);
        }
    }, [isLoading, hasMore, fetchUserSnaps]);

    // Reset and load initial snaps when username changes
    useEffect(() => {
        // Skip if no username
        if (!username) return;

        // Reset state for new username
        resetSnaps();
        const requestId = ++requestIdRef.current;

        // Use a flag to prevent double-fetch in StrictMode
        let cancelled = false;

        const loadInitial = async () => {
            if (cancelled) return;

            setIsLoading(true);
            try {
                const newSnaps = await fetchUserSnaps(requestId);
                if (cancelled || requestId !== requestIdRef.current) return;

                if (newSnaps.length > 0) {
                    setSnaps(newSnaps);
                }
            } catch {
                if (!cancelled) setHasMore(false);
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        };

        loadInitial();

        return () => {
            cancelled = true;
        };
    }, [username]); // Only depend on username - resetSnaps and fetchUserSnaps are stable via useCallback

    return {
        snaps: snaps.map(snap => ({
            ...snap,
            media: extractMediaFromSnap(snap)
        })),
        isLoading,
        hasMore,
        loadMoreSnaps,
        resetSnaps
    };
}
