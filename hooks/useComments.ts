'use client'
import HiveClient from "@/lib/hive/hiveclient"
import { useCallback, useEffect, useState } from "react"
import { Discussion } from "@hiveio/dhive"
import { filterAutoComments } from '@/lib/utils/postUtils'
import { discussionToReplies } from '@/lib/hive/discussionTree'


export interface ListCommentsParams {
    start: []
    limit: number
    order: string
}

async function fetchComments(
    author: string,
    permlink: string,
    recursive: boolean = false
): Promise<Discussion[]> {
    try {

        const comments = (await HiveClient.database.call("get_content_replies", [
            author,
            permlink,
        ])) as Discussion[];

        // Apply quality filtering to all comments
        const filteredComments = filterAutoComments(comments);

        if (recursive) {
            const fetchReplies = async (discussion: Discussion): Promise<Discussion> => {
                if (discussion.children && discussion.children > 0) {
                    const replies = await fetchComments(discussion.author, discussion.permlink, true);
                    // Apply filtering to nested replies as well
                    discussion.replies = filterAutoComments(replies) as any;
                }
                return discussion;
            };
            const commentsWithReplies = await Promise.all(filteredComments.map(fetchReplies));
            return commentsWithReplies;
        } else {
            return filteredComments;
        }
    } catch (error) {
        console.error("Failed to fetch comments:", error);
        return [];
    }
}

// One bridge.get_discussion returns the whole thread; the per-level walk is
// the fallback when a node fails or the result lacks the root.
async function fetchCommentTree(author: string, permlink: string): Promise<Discussion[]> {
    try {
        const discussion = await HiveClient.call("bridge", "get_discussion", { author, permlink });
        return discussionToReplies(discussion, author, permlink, filterAutoComments);
    } catch (error) {
        console.error("get_discussion failed, walking the replies:", error);
        return fetchComments(author, permlink, true);
    }
}

export function useComments(
    author: string,
    permlink: string,
    recursive: boolean = false
) {
    const [comments, setComments] = useState<Discussion[]>([])
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    const fetchAndUpdateComments = useCallback(async () => {
        setIsLoading(true);
        setError(null);
        try {
            setComments(
                recursive
                    ? await fetchCommentTree(author, permlink)
                    : await fetchComments(author, permlink, false)
            );
            setIsLoading(false);
        } catch (err: any) {
            setError(err.message ? err.message : "Error loading comments");
            console.error(err);
            setIsLoading(false);
        }
    }, [author, permlink, recursive]);

    useEffect(() => {
        fetchAndUpdateComments();
    }, [fetchAndUpdateComments]);

    const addComment = useCallback((newComment: Discussion) => {
        setComments((existingComments) => [...existingComments, newComment]);
    }, []);

    const updateComments = useCallback(async () => {
        await fetchAndUpdateComments();
    }, [fetchAndUpdateComments]);

    return {
        comments,
        error,
        isLoading,
        addComment,
        updateComments,
    };
}
