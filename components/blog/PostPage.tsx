// app/page.tsx
"use client";

import { checkDiscussionRoot } from "@/lib/hive/discussionAccess";
import { hasPrivateContent } from "@/lib/hive/privatePostPreview";
import { Box, Flex, Spinner } from "@chakra-ui/react";
import SnapList from "../homepage/SnapList";
import { useEffect, useState, useMemo, useCallback } from "react";
import { Discussion } from "@hiveio/dhive"; // Ensure this import is consistent
import Conversation from "../homepage/Conversation";
import SnapReplyModal from "../homepage/SnapReplyModal";
import { getPost } from "@/lib/hive/client-functions";
import PrivatePostReader from "./PrivatePostReader";
import PostDetails from "@/components/blog/PostDetails";
import { useComments } from "@/hooks/useComments";
import InitFrameSDK from "@/hooks/init-frame-sdk";
import BountyDetail from "@/components/bounties/BountyDetail";
import ContentErrorWatcher from "@/components/shared/ContentErrorWatcher";

interface PostPageProps {
  author: string;
  permlink: string;
}

export default function PostPage({ author, permlink }: PostPageProps) {
  // Add InitFrameSDK at the top so it runs on mount
  InitFrameSDK();

  return <LoadedPost key={JSON.stringify([author, permlink])} author={author} permlink={permlink} />;
}

function LoadedPost({ author, permlink }: PostPageProps) {
  const [post, setPost] = useState<Discussion | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    getPost(author, permlink).then(value => checkDiscussionRoot(value, getPost)).then(value => { if (active) setPost(value); })
      .catch(() => { if (active) setError("Failed to load post"); });
    return () => { active = false; };
  }, [author, permlink]);

  if (error) return <Box role="alert">{error}</Box>;
  if (!post || !author || !permlink) {
    return (
      <Box
        display="flex"
        justifyContent="center"
        alignItems="center"
        height="100vh"
      >
        <Spinner size="xl" color="primary" />
      </Box>
    );
  }

  if (hasPrivateContent(post)) return <PrivatePostReader post={post} />;

  // Detect if this is a bounty post
  if (post.body?.includes("Trick/Challenge:")) {
    return (
      <ContentErrorWatcher>
        <BountyDetail post={post} />
      </ContentErrorWatcher>
    );
  }

  return <PublicPost post={post} />;
}

function PublicPost({ post }: { post: Discussion }) {
  const { author, permlink } = post;
  const [conversation, setConversation] = useState<Discussion | undefined>();
  const [reply, setReply] = useState<Discussion>();
  const [isOpen, setIsOpen] = useState(false);
  const [newComment, setNewComment] = useState<Discussion | null>(null); // Define the state

  const data = useComments(author, permlink, true);
  const commentsData = useMemo(
    () => ({
      ...data,
      loadNextPage: () => {},
      hasMore: false,
    }),
    [data]
  );

  const onOpen = useCallback(() => setIsOpen(true), []);
  const onClose = useCallback(() => setIsOpen(false), []);

  const handleNewComment = useCallback(
    (newComment: Partial<Discussion> | CharacterData) => {
      setNewComment(newComment as Discussion); // Type assertion
    },
    []
  );

  return (
    <ContentErrorWatcher>
      <Box className="post-page" bg="background" color="text" minH="100vh">
        <Flex
          direction={{ base: "column", md: "row" }}
          h={{ base: "auto", md: "100vh" }}
          gap={4}
        >
          <Box
            flex={1}
            h={{ base: "auto", md: "100vh" }}
            overflowY="auto"
            sx={{
              "&::-webkit-scrollbar": { display: "none" },
              scrollbarWidth: "none",
            }}
          >
            <PostDetails post={post} onOpenConversation={onOpen} />
          </Box>
          <Box
            id="comments"
            width={{ base: "100%", md: "35%" }}
            h={{ base: "auto", md: "100vh" }}
            overflowY="auto"
            sx={{
              "&::-webkit-scrollbar": { display: "none" },
              scrollbarWidth: "none",
            }}
          >
            {!conversation ? (
              <>
                <SnapList
                  author={author}
                  permlink={permlink}
                  setConversation={setConversation}
                  onOpen={onOpen}
                  setReply={setReply}
                  newComment={newComment}
                  setNewComment={setNewComment}
                  post={true}
                  threadComments
                  data={commentsData}
                />
              </>
            ) : (
              <Conversation
                discussion={conversation}
                setConversation={setConversation}
                onOpen={onOpen}
                setReply={setReply}
              />
            )}
          </Box>
        </Flex>
        {isOpen && (
          <SnapReplyModal
            isOpen={isOpen}
            onClose={onClose}
            discussion={reply}
            onNewReply={handleNewComment}
          />
        )}
      </Box>
    </ContentErrorWatcher>
  );
}
