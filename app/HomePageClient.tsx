"use client";

import { Flex, Box, useBreakpointValue } from "@chakra-ui/react";
import SnapList from "@/components/homepage/SnapList";
import { ErrorBoundaryWithReport } from "@/components/shared/ErrorBoundary";
import dynamic from "next/dynamic";
import { useState } from "react";
import { Discussion } from "@hiveio/dhive";
import Conversation from "@/components/homepage/Conversation";
import SnapReplyModal from "@/components/homepage/SnapReplyModal";
import { useSnaps } from "@/hooks/useSnaps";
import { HIVE_CONFIG } from "@/config/app.config";
import type { FeaturedSpot } from "@/lib/spotmap/featured";

// Loaded only from md up: on mobile it is hidden, and mounting it would still
// fetch ranked posts, HiveHub stats and the user location.
const RightSidebar = dynamic(() => import("@/components/layout/RightSideBar"), { ssr: false });

interface HomePageClientProps {
  /**
   * Optional SSR-rendered spot for the "Discover a spot" widget. Lets
   * the right sidebar render the widget with real content on first
   * paint instead of a loading skeleton.
   */
  initialFeaturedSpot?: FeaturedSpot | null;
  /** Feed page 1 fetched on the server (ISR), so the cards are in the HTML. */
  initialSnaps?: Discussion[] | null;
}

export default function HomePageClient({ initialFeaturedSpot, initialSnaps }: HomePageClientProps = {}) {
  const thread_author = HIVE_CONFIG.THREADS.AUTHOR;
  const thread_permlink = HIVE_CONFIG.THREADS.PERMLINK;

  // Mobile-only: conversation drawer state
  const [conversation, setConversation] = useState<Discussion | undefined>();
  const [reply, setReply] = useState<Discussion>();
  const [isOpen, setIsOpen] = useState(false);
  const [newComment, setNewComment] = useState<Discussion | null>(null);

  const onOpen = () => setIsOpen(true);
  const onClose = () => setIsOpen(false);

  const handleNewComment = (
    newComment: Partial<Discussion> | CharacterData
  ) => {
    setNewComment(newComment as Discussion);
  };

  const snaps = useSnaps(initialSnaps);
  // false on the server and first render (ssr default), so mobile never mounts it.
  const isDesktop = useBreakpointValue({ base: false, md: true });

  return (
    <Flex direction={{ base: "column", md: "row" }} justifyContent="center">
      <Box
        maxH="100vh"
        overflowY="auto"
        width={{ base: "100%", md: "600px", lg: "600px" }}
        maxWidth="600px"
        borderLeft="1px"
        borderRight="1px"
        borderColor="muted"
        p={0}
        pt={2}
        justifyContent="center"
        sx={{
          "&::-webkit-scrollbar": {
            display: "none",
          },
          scrollbarWidth: "none",
        }}
        id="scrollableDiv"
      >
        {/* Always show SnapList */}
        <ErrorBoundaryWithReport>
          <SnapList
            author={thread_author}
            permlink={thread_permlink}
            setConversation={setConversation} // Mobile only - desktop uses inline composer
            onOpen={onOpen}
            setReply={setReply}
            newComment={newComment}
            setNewComment={setNewComment}
            data={snaps}
          />
        </ErrorBoundaryWithReport>

        {/* Mobile conversation drawer - only show on mobile when conversation exists */}
        {conversation && (
          <Box display={{ base: "block", md: "none" }}>
            <Conversation
              discussion={conversation}
              setConversation={setConversation}
              onOpen={onOpen}
              setReply={setReply}
              isOpen={!!conversation}
            />
          </Box>
        )}
      </Box>

      <Box display={{ base: "none", md: "block", lg: "block" }} w="400px">
        {isDesktop && <RightSidebar initialFeaturedSpot={initialFeaturedSpot} />}
      </Box>
      {isOpen && (
        <SnapReplyModal
          isOpen={isOpen}
          onClose={onClose}
          discussion={reply}
          onNewReply={handleNewComment}
        />
      )}
    </Flex>
  );
}
