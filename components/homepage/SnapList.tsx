import React, { useCallback, useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import InfiniteScroll from "react-infinite-scroll-component";
import {
  Box,
  Spinner,
  VStack,
  HStack,
  Text,
  SimpleGrid,
  useDisclosure,
} from "@chakra-ui/react";
import { FaGift, FaHive } from "react-icons/fa";
import { useRouter } from "next/navigation";
import Snap from "./Snap";
import { Discussion } from "@hiveio/dhive";
import LogoMatrix from "../graphics/LogoMatrix";
import { filterAutoComments } from "@/lib/utils/postUtils";
import useEffectiveHiveUser from "@/hooks/useEffectiveHiveUser";
import { useAccount } from "wagmi";
import SidebarLogo from "../graphics/SidebarLogo";
import { SoftVoteProvider } from "@/contexts/SoftVoteContext";
import { SoftPostProvider } from "@/contexts/SoftPostContext";

// Deferred — only loaded when user interacts
const SnapComposer = dynamic(() => import("./SnapComposer"), { ssr: false });
const AirdropModal = dynamic(() => import("../airdrop/AirdropModal").then(m => m.AirdropModal), { ssr: false });

interface SnapListProps {
  author: string;
  permlink: string;
  setConversation: (conversation: Discussion) => void;
  onOpen: () => void;
  setReply: (reply: Discussion) => void;
  newComment: Discussion | null;
  setNewComment: (Discussion: Discussion | null) => void;
  post?: boolean;
  data: InfiniteScrollData;
  hideComposer?: boolean;
  /**
   * Render the list as one conversation: rows are chained by the thread
   * connector and the separators between them are dropped. Off by default —
   * `post` alone is not enough, since bounty submissions are also comments on
   * a post yet are independent entries rather than a discussion.
   */
  threadComments?: boolean;
}

interface InfiniteScrollData {
  comments: Discussion[];
  loadNextPage: () => void; // Default can be an empty function in usage
  isLoading: boolean;
  hasMore: boolean; // Default can be `false` in usage
}

export default function SnapList({
  author,
  permlink,
  setConversation,
  onOpen: onOpenConversation,
  setReply,
  newComment,
  setNewComment,
  post = false,
  data,
  hideComposer = false,
  threadComments = false,
}: SnapListProps) {
  const { comments, loadNextPage, isLoading, hasMore } = data;
  const [displayedComments, setDisplayedComments] = useState<Discussion[]>(comments ?? []);

  // Get authentication status
  const { canUseAppFeatures } = useEffectiveHiveUser(); // Hive connection (wallet or userbase)
  const { isConnected } = useAccount(); // Ethereum connection
  const router = useRouter(); // Next.js navigation

  // Modal state for airdrop
  const {
    isOpen: isAirdropOpen,
    onOpen: onAirdropOpen,
    onClose: onAirdropClose,
  } = useDisclosure();

  // Mounted state
  const [hasMounted, setHasMounted] = useState(false);
  useEffect(() => {
    setHasMounted(true);
  }, []);

  // Update displayed comments when data.comments changes or newComment is added
  useEffect(() => {
    if (comments) {
      setDisplayedComments(comments);
    }
  }, [comments]);

  useEffect(() => {
    if (newComment) {
      setDisplayedComments((prevComments) => {
        const exists = prevComments.some(
          (c) => c.permlink === (newComment as any).permlink,
        );
        if (!exists) {
          return [newComment as unknown as Discussion, ...prevComments];
        }
        return prevComments;
      });
    }
  }, [newComment]);

  const handleNewComment = (newComment: Partial<Discussion>) => {
    if (typeof setNewComment === "function") {
      setNewComment(newComment as unknown as Discussion);
    } else {
      console.warn("setNewComment is not a function");
      setDisplayedComments((prev) => [
        newComment as unknown as Discussion,
        ...prev,
      ]);
    }
  };

  const handleDeleteComment = useCallback((permlink: string) => {
    setDisplayedComments((prev) =>
      prev.filter((comment) => comment.permlink !== permlink),
    );
  }, []);

  // Filter out deleted posts (soft-deleted content)
  const filterDeletedPosts = (comments: Discussion[]): Discussion[] => {
    return comments.filter((comment) => {
      const body = comment.body?.trim().toLowerCase();
      return body !== "deleted";
    });
  };

  // Filter out duplicate posts by the same author with identical content
  const filterDuplicates = (comments: Discussion[]): Discussion[] => {
    const seen = new Map<string, Set<string>>();

    return comments.filter((comment) => {
      const commentAuthor = comment.author;
      const content = (comment.body?.trim() || "").toLowerCase();

      if (!content) return true; // Keep empty posts

      if (!seen.has(commentAuthor)) {
        seen.set(commentAuthor, new Set());
      }

      const authorContents = seen.get(commentAuthor)!;

      if (authorContents.has(content)) {
        if (process.env.NODE_ENV === "development") {
          console.log("🗑️ Hiding duplicate post:", {
            author: commentAuthor,
            permlink: comment.permlink,
            preview: content.substring(0, 50) + "...",
          });
        }
        return false; // Filter out duplicate
      }

      authorContents.add(content);
      return true; // Keep unique post
    });
  };

  const filteredAndSortedComments = useMemo(() => {
    return filterDuplicates(
      filterDeletedPosts(filterAutoComments([...displayedComments])),
    ).sort((a: Discussion, b: Discussion) => {
      const aDate = new Date(a.created).getTime();
      const bDate = new Date(b.created).getTime();
      return bDate - aDate;
    });
  }, [displayedComments]);

  // Conditionally render after all hooks have run. Server-seeded cards (home
  // page 1) render on the server; the composer waits for wallet state below.
  if (!hasMounted && filteredAndSortedComments.length === 0) return null;

  return (
    <VStack spacing={1} align="stretch" mx="auto">
      {isLoading && filteredAndSortedComments.length === 0 ? (
        <Box textAlign="center" mt={-1}>
          <LogoMatrix />
        </Box>
      ) : (
        <>
          {hasMounted && !hideComposer && (
            <>
              {canUseAppFeatures ? (
                // User is connected to Hive - show SnapComposer
                <SnapComposer
                  pa={author}
                  pp={permlink}
                  onNewComment={
                    handleNewComment as (
                      newComment: Partial<Discussion>,
                    ) => void
                  }
                  onClose={() => null}
                />
              ) : isConnected ? (
                // User is connected to Ethereum but not Hive - show action buttons
                <Box
                  p={2}
                  borderRadius="xl"
                  _dark={{ borderColor: "gray.600" }}
                  mb={4}
                >
                  <VStack spacing={6}>
                    {/* Action Buttons Grid */}
                    <SimpleGrid columns={2} spacing={4} w="full">
                      {/* Create Airdrop Button */}
                      <Box
                        w="full"
                        p={3}
                        bg="primary.100"
                        _dark={{
                          bg: "primary.800",
                          borderColor: "primary.600",
                        }}
                        border="1px solid"
                        borderColor="primary.300"
                        cursor="pointer"
                        transition="all 0.2s"
                        _hover={{
                          transform: "translateY(-2px)",
                          boxShadow: "lg",
                          borderColor: "primary.400",
                        }}
                        onClick={() => {
                          onAirdropOpen();
                        }}
                      >
                        <HStack spacing={3}>
                          <Box
                            w={10}
                            h={10}
                            bg="primary.200"
                            _dark={{ bg: "primary.700" }}
                            display="flex"
                            alignItems="center"
                            justifyContent="center"
                          >
                            <FaGift
                              size={20}
                              color="var(--chakra-colors-primary-500)"
                            />
                          </Box>
                          <VStack align="start" spacing={0} flex={1}>
                            <Text
                              fontSize="md"
                              fontWeight="semibold"
                              color="primary.700"
                              _dark={{ color: "primary.100" }}
                            >
                              Create Airdrop
                            </Text>
                          </VStack>
                        </HStack>
                      </Box>

                      {/* Get Skatehive Account Button */}
                      <Box
                        w="full"
                        p={3}
                        bg="primary.200"
                        _dark={{
                          bg: "primary.700",
                          borderColor: "primary.500",
                        }}
                        border="1px solid"
                        borderColor="primary.400"
                        cursor="pointer"
                        transition="all 0.2s"
                        _hover={{
                          transform: "translateY(-2px)",
                          boxShadow: "lg",
                          borderColor: "primary.500",
                        }}
                        onClick={() => {
                          window.open(
                            "https://base.skatehive.app",
                            "_blank",
                            "noopener,noreferrer",
                          );
                        }}
                      >
                        <HStack spacing={3}>
                          <Box
                            w={10}
                            h={10}
                            bg="primary.300"
                            _dark={{ bg: "primary.600" }}
                            display="flex"
                            alignItems="center"
                            justifyContent="center"
                          >
                            <FaHive
                              size={20}
                              color="var(--chakra-colors-primary-600)"
                            />
                          </Box>
                          <VStack align="start" spacing={0} flex={1}>
                            <Text
                              fontSize="md"
                              fontWeight="semibold"
                              color="primary.800"
                              _dark={{ color: "primary.50" }}
                            >
                              Get Hive Account
                            </Text>
                          </VStack>
                        </HStack>
                      </Box>

                      {/* Auction Button */}
                      <Box
                        w="full"
                        p={3}
                        bg="primary.300"
                        _dark={{
                          bg: "primary.600",
                          borderColor: "primary.400",
                        }}
                        border="1px solid"
                        borderColor="primary.500"
                        cursor="pointer"
                        transition="all 0.2s"
                        _hover={{
                          transform: "translateY(-2px)",
                          boxShadow: "lg",
                          borderColor: "primary.600",
                        }}
                        onClick={() => {
                          router.push("/auction");
                        }}
                      >
                        <HStack spacing={3} alignContent={"center"}>
                          <Box
                            w={10}
                            h={10}
                            bg="primary.400"
                            _dark={{ bg: "primary.500" }}
                            borderRadius="full"
                            overflow="hidden"
                            display="flex"
                            alignItems="center"
                            justifyContent="center"
                          >
                            <SidebarLogo prioritizeAuctionImage={true} />
                          </Box>
                          <VStack align="start" spacing={0} flex={1}>
                            <Text
                              fontSize="md"
                              fontWeight="semibold"
                              color="primary.900"
                            >
                              Bid on Auction
                            </Text>
                          </VStack>
                        </HStack>
                      </Box>
                    </SimpleGrid>
                  </VStack>
                </Box>
              ) : (
                // User is not connected to anything - show welcome message
                <></>
              )}
            </>
          )}

          {/* Airdrop Modal */}
          <AirdropModal
            isOpen={isAirdropOpen}
            onClose={onAirdropClose}
            leaderboardData={[]}
            initialSortOption="points"
          />

          <InfiniteScroll
            dataLength={filteredAndSortedComments.length}
            next={loadNextPage}
            hasMore={hasMore}
            loader={
              <Box textAlign="center" mt={4}>
                {/* Changed the spinner to LoadingComponent */}
                <Spinner />
              </Box>
            }
            scrollableTarget="scrollableDiv"
            // The library defaults its own div to overflow:auto, which drew a second, useless scrollbar.
            style={{ overflow: "visible" }}
          >
            <SoftPostProvider posts={filteredAndSortedComments}>
              <SoftVoteProvider posts={filteredAndSortedComments}>
                <VStack
                  spacing={1}
                  align="stretch"
                  // A threaded list is one conversation, so the connector is
                  // what relates the rows; keeping the rules as well would say
                  // "separate" and "chained" at the same time.
                  divider={
                    threadComments ? undefined : (
                      <Box borderBottom="1px solid" borderColor="muted" />
                    )
                  }
                >
                  {filteredAndSortedComments.map(
                    (discussion: Discussion, index: number) => (
                      <Snap
                        key={discussion.permlink}
                        discussion={discussion}
                        onOpen={onOpenConversation}
                        setReply={setReply}
                        {...(!post ? { setConversation } : {})}
                        onDelete={handleDeleteComment}
                        isCommentRow={threadComments}
                        hasFollowingThreadRow={
                          threadComments &&
                          index < filteredAndSortedComments.length - 1
                        }
                      />
                    )
                  )}
                </VStack>
              </SoftVoteProvider>
            </SoftPostProvider>
          </InfiniteScroll>
        </>
      )}
    </VStack>
  );
}
