"use client";
import React, {
  useState,
  useMemo,
  useCallback,
  memo,
  useRef,
  useEffect,
} from "react";
import { Box, Alert, AlertIcon, Container, Center, Text } from "@chakra-ui/react";
import { ErrorBoundaryWithReport } from "@/components/shared/ErrorBoundary";
import useHiveAccount from "@/hooks/useHiveAccount";
import LoadingComponent from "../homepage/loadingComponent";
import PostInfiniteScroll from "../blog/PostInfiniteScroll";
import { useAioha } from "@aioha/react-ui";
import EditProfile from "./EditProfile";
import { VideoPart } from "@/types/VideoPart";
import VideoPartsView from "./VideoPartsView";

// Import modular components
// ProfileCoverImage removed - now integrated into ProfileHeaderWrapper
import PrivateProfileControl from "./PrivateProfileControl";
import ProfileHeader from "./ProfileHeader";
import ViewModeSelector from "./ViewModeSelector";
import MagazineModal from "../shared/MagazineModal";
import SnapsGrid from "./SnapsGrid";
import SoftSnapsGrid from "./SoftSnapsGrid";
import EditUserbaseProfile from "./EditUserbaseProfile";
import { useProfileDebug } from "@/lib/utils/profileDebug";
import FarcasterCastsView from "./FarcasterCastsView";

// Import custom hooks
import useProfileData from "@/hooks/useProfileData";
import useFollowStatus from "@/hooks/useFollowStatus";
import useProfilePosts from "@/hooks/useProfilePosts";
import useViewMode from "@/hooks/useViewMode";
import useIsMobile from "@/hooks/useIsMobile";
import useUserbaseProfile from "@/hooks/useUserbaseProfile";
import useUserbaseSoftPosts from "@/hooks/useUserbaseSoftPosts";
import { useViewerHiveIdentity } from "@/hooks/useViewerHiveIdentity";
import { useTranslations } from "@/lib/i18n/hooks";
import { useUserbaseAuth } from "@/contexts/UserbaseAuthContext";
import { Discussion } from "@hiveio/dhive";
import MoreFromAuthor from "@/components/user/MoreFromAuthor";
import { clearUserSnapsPrefetch, prefetchUserSnaps } from "@/lib/profile/userSnapsFeed";
import { validateHiveUsernameFormat } from "@/lib/utils/hiveAccountUtils";

// Memoized SnapsGrid to prevent unnecessary re-renders
const MemoizedSnapsGrid = memo(function MemoizedSnapsGrid({
  username,
  hasSoftSnaps,
}: {
  username: string;
  hasSoftSnaps?: boolean;
}) {
  return <SnapsGrid username={username} hasSoftSnaps={hasSoftSnaps} />;
});

// Memoized PostInfiniteScroll to prevent re-renders
const MemoizedPostInfiniteScroll = memo(function MemoizedPostInfiniteScroll(
  props: any
) {
  return <PostInfiniteScroll {...props} />;
});

// Optimized content views component with conditional mounting to reduce re-renders
const ContentViews = memo(function ContentViews({
  viewMode,
  postProps,
  videoPartsProps,
  username,
  snapsUsername,
  softSnaps,
  hasHiveProfile,
  farcasterFid,
  farcasterUsername,
}: {
  viewMode: string;
  postProps: {
    allPosts: any[];
    fetchPosts: () => Promise<void>;
    viewMode: "grid" | "list";
    context: "profile";
    hideAuthorInfo: boolean;
    isLoading: boolean;
    hasMore: boolean;
    error?: string | null;
    onRetry?: () => void;
  };
  videoPartsProps: {
    profileData: ProfileData;
    username: string;
    onProfileUpdate: (data: Partial<ProfileData>) => void;
    isOwner?: boolean;
  };
  username: string;
  snapsUsername?: string | null;
  softSnaps?: Discussion[];
  hasHiveProfile: boolean;
  farcasterFid?: number | null;
  farcasterUsername?: string | null;
}) {
  const debug = useProfileDebug("ContentViews");

  // Lazy mount: only render a tab's content once it's been visited.
  const [visited, setVisited] = useState<Set<string>>(new Set([viewMode]));

  useEffect(() => {
    setVisited((prev) => {
      if (prev.has(viewMode)) return prev;
      debug.tab("first visit", viewMode);
      return new Set(prev).add(viewMode);
    });
  }, [viewMode, debug]);

  const isPostsTab = ["grid", "list"].includes(viewMode);
  const hasVisitedPosts = visited.has("grid") || visited.has("list");

  return (
    <>
      {hasHiveProfile && (
        <>
          {visited.has("videoparts") && (
            <Box display={viewMode === "videoparts" ? "block" : "none"}>
              <VideoPartsView {...videoPartsProps} />
            </Box>
          )}

          {visited.has("snaps") && (
            <Box display={viewMode === "snaps" ? "block" : "none"}>
              {snapsUsername && <MemoizedSnapsGrid username={snapsUsername} hasSoftSnaps={(softSnaps || []).length > 0} />}
              <SoftSnapsGrid snaps={softSnaps || []} />
            </Box>
          )}
        </>
      )}

      {visited.has("casts") && (
        <Box display={viewMode === "casts" ? "block" : "none"}>
          {farcasterFid ? (
            <FarcasterCastsView
              fid={farcasterFid}
              username={farcasterUsername || undefined}
            />
          ) : (
            <Box
              minH="400px"
              display="flex"
              alignItems="center"
              justifyContent="center"
            >
              <Box
                p={6}
                border="1px solid"
                borderColor="dim"
                borderRadius="none"
                bg="muted"
              >
                <Text color="dim" fontFamily="mono" fontSize="sm">
                  No Farcaster account linked
                </Text>
              </Box>
            </Box>
          )}
        </Box>
      )}

      {hasVisitedPosts && (
        <Box display={isPostsTab ? "block" : "none"}>
          <MemoizedPostInfiniteScroll
            key={`posts-${viewMode}`}
            {...postProps}
          />
        </Box>
      )}
    </>
  );
});

interface ProfilePageProps {
  username: string;
}

export interface ProfileData {
  profileImage: string;
  coverImage: string;
  website: string;
  name: string;
  followers: number;
  following: number;
  location: string;
  about: string;
  ethereum_address?: string;
  /** Self-claimed Bitcoin address (Hive extensions.wallets.btc_address). */
  btc_address?: string;
  video_parts?: VideoPart[];
  vote_weight?: number;
  vp_percent?: string;
  rc_percent?: string;
  zineCover?: string;
  svs_profile?: string;
  /** Self-claimed Instagram handle (no @). Surfaces in IG cross-post captions. */
  instagram?: string;
}

// Wrapper that isolates useFollowStatus + context hooks from ProfilePage.
// Owns useAioha, useUserbaseAuth, useViewerHiveIdentity so their context
// updates only re-render this wrapper, not the entire ProfilePage tree.
const ProfileHeaderWithFollow = memo(function ProfileHeaderWithFollow({
  followTarget,
  isHiveProfile,
  hiveLookupHandle,
  userbaseUser: userbaseUserProp,
  ...rest
}: {
  followTarget: string;
  isHiveProfile: boolean;
  hiveLookupHandle: string;
  userbaseUser: { id: string } | null;
} & Omit<
  React.ComponentProps<typeof ProfileHeader>,
  | "isFollowing"
  | "isFollowLoading"
  | "onFollowingChange"
  | "onLoadingChange"
  | "user"
  | "isOwner"
  | "isUserbaseOwner"
  | "viewerHiveUsername"
>) {
  useProfileDebug("ProfileHeaderWithFollow");

  // Context hooks — isolated here so their updates don't cascade to ProfilePage
  const { user } = useAioha();
  const { user: currentUserbaseUser } = useUserbaseAuth();
  const viewerHiveUsername = useViewerHiveIdentity();
  const [storedPostingKeyHiveUser, setStoredPostingKeyHiveUser] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadStoredPostingKeyStatus() {
      if (!currentUserbaseUser || user) {
        setStoredPostingKeyHiveUser(null);
        return;
      }

      try {
        const response = await fetch("/api/userbase/keys/hive-info", {
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({}));
        if (!cancelled) {
          setStoredPostingKeyHiveUser(
            response.ok && data?.has_key && data?.hive_username
              ? data.hive_username
              : null
          );
        }
      } catch {
        if (!cancelled) setStoredPostingKeyHiveUser(null);
      }
    }

    loadStoredPostingKeyStatus();
    return () => {
      cancelled = true;
    };
  }, [currentUserbaseUser, user]);

  const actionActor = user || storedPostingKeyHiveUser;
  const followStatusActor = actionActor || viewerHiveUsername;
  const useStoredPostingKey = Boolean(!user && storedPostingKeyHiveUser);

  const { isFollowing, isFollowLoading, updateFollowing, updateLoading } =
    useFollowStatus(isHiveProfile ? followStatusActor : null, followTarget);

  const isOwner = useMemo(
    () => {
      if (!isHiveProfile) return false;
      if (user && user === hiveLookupHandle) return true;
      if (viewerHiveUsername && viewerHiveUsername === hiveLookupHandle)
        return true;
      return false;
    },
    [user, hiveLookupHandle, isHiveProfile, viewerHiveUsername]
  );
  const isUserbaseOwner = useMemo(
    () =>
      !!(
        currentUserbaseUser &&
        userbaseUserProp &&
        currentUserbaseUser.id === userbaseUserProp.id
      ),
    [currentUserbaseUser, userbaseUserProp]
  );

  return (
    <ProfileHeader
      {...rest}
      user={isHiveProfile ? actionActor : null}
      isOwner={isOwner}
      isUserbaseOwner={isUserbaseOwner}
      isFollowing={isFollowing}
      isFollowLoading={isFollowLoading}
      onFollowingChange={updateFollowing}
      onLoadingChange={updateLoading}
      viewerHiveUsername={viewerHiveUsername}
      useStoredPostingKey={useStoredPostingKey}
    />
  );
});

// Wrapper that isolates useProfilePosts state changes from ProfilePage
// Also owns MagazineModal since it needs combinedPosts
const ContentViewsWithData = memo(function ContentViewsWithData({
  hivePostsHandle,
  viewMode,
  softPages,
  softSnaps,
  softPostsLoading,
  videoPartsProps,
  username,
  snapsUsername,
  hasHiveProfile,
  farcasterFid,
  farcasterUsername,
  magazineProps,
  closeMagazine,
}: {
  hivePostsHandle: string;
  viewMode: string;
  softPages: Discussion[];
  softSnaps: Discussion[];
  softPostsLoading: boolean;
  videoPartsProps: {
    profileData: ProfileData;
    username: string;
    onProfileUpdate: (data: Partial<ProfileData>) => void;
  };
  username: string;
  snapsUsername: string | null;
  hasHiveProfile: boolean;
  farcasterFid: number | null;
  farcasterUsername: string | null;
  magazineProps: {
    hiveUsername: string;
    zineCover?: string;
    userProfileImage: string;
    displayName: string;
    userLocation: string;
  };
  closeMagazine: () => void;
}) {
  useProfileDebug("ContentViewsWithData");
  // Fetch Hive posts only on the tabs that show them (not snaps, videoparts, casts)
  const needsHivePosts = ["grid", "list", "magazine"].includes(viewMode);
  const {
    posts: hivePosts,
    fetchPosts: fetchHivePosts,
    isLoading: postsLoading,
    hasMore,
    error: postsError,
  } = useProfilePosts(hivePostsHandle, needsHivePosts);

  const combinedPosts = useMemo(() => {
    if (!["grid", "list", "magazine"].includes(viewMode)) {
      return [];
    }
    return [...hivePosts, ...softPages].sort(
      (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()
    );
  }, [hivePosts, softPages, viewMode]);

  const postProps = useMemo(() => {
    if (!["grid", "list"].includes(viewMode)) {
      return {
        allPosts: [],
        fetchPosts: () => Promise.resolve(),
        viewMode: "grid" as const,
        context: "profile" as const,
        hideAuthorInfo: true,
        isLoading: false,
        hasMore: false,
        error: null,
      };
    }

    return {
      allPosts: combinedPosts,
      fetchPosts: hivePostsHandle ? fetchHivePosts : () => Promise.resolve(),
      viewMode: viewMode as "grid" | "list",
      context: "profile" as const,
      hideAuthorInfo: true,
      isLoading: (hivePostsHandle ? postsLoading : false) || softPostsLoading,
      hasMore: hivePostsHandle ? hasMore : false,
      error: hivePostsHandle ? postsError : null,
      onRetry: hivePostsHandle ? fetchHivePosts : undefined,
    };
  }, [
    combinedPosts,
    fetchHivePosts,
    viewMode,
    postsLoading,
    softPostsLoading,
    hivePostsHandle,
    hasMore,
    postsError,
  ]);

  return (
    <>
      {viewMode === "magazine" && (
        <MagazineModal
          isOpen={viewMode === "magazine"}
          onClose={closeMagazine}
          hiveUsername={magazineProps.hiveUsername}
          posts={combinedPosts}
          zineCover={magazineProps.zineCover}
          userProfileImage={magazineProps.userProfileImage}
          displayName={magazineProps.displayName}
          userLocation={magazineProps.userLocation}
        />
      )}
      <ContentViews
        viewMode={viewMode}
        postProps={postProps}
        videoPartsProps={videoPartsProps}
        username={username}
        snapsUsername={snapsUsername}
        softSnaps={softSnaps}
        hasHiveProfile={hasHiveProfile}
        farcasterFid={farcasterFid}
        farcasterUsername={farcasterUsername}
      />
    </>
  );
});

const ProfilePage = memo(function ProfilePage({ username }: ProfilePageProps) {
  const debug = useProfileDebug("ProfilePage");

  const { profile: userbaseProfile, isLoading: userbaseLoading, refresh: refreshUserbaseProfile } =
    useUserbaseProfile(username);
  const userbaseUser = userbaseProfile?.user ?? null;
  const userbaseIdentities = useMemo(
    () => userbaseProfile?.identities ?? [],
    [userbaseProfile?.identities]
  );
  const userbaseMatch = userbaseProfile?.match ?? null;
  const hiveIdentity = userbaseIdentities.find((item) => item.type === "hive");
  const farcasterIdentity = userbaseIdentities.find((item) => item.type === "farcaster");
  const hiveIdentityHandle = hiveIdentity?.handle || null;
  const farcasterIdentityFid = farcasterIdentity?.external_id || null;
  const farcasterIdentityHandle = farcasterIdentity?.handle || null;
  const farcasterCustodyAddress = farcasterIdentity?.address?.toLowerCase() || null;
  const t = useTranslations();
  // Get all EVM identities and prioritize them
  const allEvmIdentities = userbaseIdentities.filter((item) => item.type === "evm");

  // EVM Address Priority:
  // 1. Hive eth_address (metadata.is_eth_address = true)
  // 2. Hive primary_wallet (metadata.is_primary_wallet = true)
  // 3. Other Hive wallets (source: "hive", not custody)
  // 4. Farcaster verified wallets (verified_via: "farcaster")
  // 5. Custody address (last resort)
  const evmIdentity = useMemo(() => {
    if (allEvmIdentities.length === 0) return null;
    if (allEvmIdentities.length === 1) return allEvmIdentities[0];

    // Sort by priority
    const sorted = [...allEvmIdentities].sort((a, b) => {
      const aPriority = a.metadata?.display_priority || 99;
      const bPriority = b.metadata?.display_priority || 99;

      // If both have display_priority, use it
      if (aPriority !== bPriority) {
        return aPriority - bPriority;
      }

      // Otherwise, use fallback logic
      const aIsCustody = a.address?.toLowerCase() === farcasterCustodyAddress;
      const bIsCustody = b.address?.toLowerCase() === farcasterCustodyAddress;

      if (aIsCustody && !bIsCustody) return 1; // b wins (custody is last)
      if (!aIsCustody && bIsCustody) return -1; // a wins

      const aIsHive = a.metadata?.source === "hive";
      const bIsHive = b.metadata?.source === "hive";

      if (aIsHive && !bIsHive) return -1; // a wins (hive first)
      if (!aIsHive && bIsHive) return 1; // b wins

      return 0;
    });

    return sorted[0];
  }, [allEvmIdentities, farcasterCustodyAddress]);

  const evmIdentityAddress = evmIdentity?.address || null;
  const isEvmAddress = /^0x[a-fA-F0-9]{40}$/.test(username);
  const hiveLookupHandle = hiveIdentityHandle || (isEvmAddress ? "" : username);
  const { hiveAccount, isLoading, error } = useHiveAccount(hiveLookupHandle);
  const tCommon = useTranslations("common");
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isUserbaseEditModalOpen, setIsUserbaseEditModalOpen] = useState(false);

  // Auto-open the edit profile modal when arriving with ?edit=1 (used by the
  // profile-setup CTA toasts), but only for the profile owner. Reads the query
  // from window.location (client-only) to avoid a useSearchParams Suspense
  // requirement on this ISR route.
  const viewerHiveUsername = useViewerHiveIdentity();
  const { user: currentUserbaseUser } = useUserbaseAuth();
  const editParamHandledRef = useRef(false);
  useEffect(() => {
    if (editParamHandledRef.current) return;
    if (typeof window === "undefined") return;
    const wantsEdit =
      new URLSearchParams(window.location.search).get("edit") === "1";
    if (!wantsEdit) return;
    const isHiveOwner =
      !!viewerHiveUsername &&
      !!hiveLookupHandle &&
      viewerHiveUsername.toLowerCase() === hiveLookupHandle.toLowerCase();
    // Match ProfilePage's display precedence (app/userbase profile wins): when
    // the viewer owns the userbase profile shown here, open the userbase editor.
    // Fall back to the Hive editor for pure-Hive owners.
    const isUserbaseOwner =
      !!currentUserbaseUser &&
      !!userbaseUser &&
      currentUserbaseUser.id === userbaseUser.id;
    if (isUserbaseOwner) {
      editParamHandledRef.current = true;
      setIsUserbaseEditModalOpen(true);
    } else if (isHiveOwner) {
      editParamHandledRef.current = true;
      setIsEditModalOpen(true);
    }
  }, [viewerHiveUsername, hiveLookupHandle, currentUserbaseUser, userbaseUser]);
  const [activeProfileView, setActiveProfileView] = useState<
    "hive" | "skate" | "farcaster" | null
  >(null);
  // useHiveAccount/useUserbaseProfile default isLoading to false until their
  // effects fire post-mount, so on the very first render neither hook is
  // "loading" yet. Without this flag the not-found branch below flashes
  // before either fetch has actually started. Client-only by design (SSR
  // and the initial hydration pass both render isMounted=false).
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Custom hooks
  const { profileData, updateProfileData, refetchBridgeData, adjustFollowerCount } = useProfileData(
    hiveLookupHandle,
    hiveAccount
  );
  const followTarget = hiveAccount ? hiveLookupHandle : "";
  const hivePostsHandle = hiveIdentityHandle || (hiveAccount ? hiveLookupHandle : "");
  const { viewMode, handleViewModeChange, closeMagazine } = useViewMode();

  const isMobile = useIsMobile();

  // The URL already names the Hive account, so start the snaps request now
  // instead of after get_accounts resolves and the grid mounts.
  useEffect(() => {
    if (viewMode !== "snaps" || isEvmAddress) return;
    if (validateHiveUsernameFormat(username).isValid) prefetchUserSnaps(username);
    return () => clearUserSnapsPrefetch(username);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username]);

  // Debounce timer ref for view mode changes
  const viewModeTimer = useRef<NodeJS.Timeout | null>(null);
  const isTransitioning = useRef(false);

  // Memoize derived values
  const isHiveProfile =
    !!hiveAccount &&
    hiveLookupHandle &&
    hiveLookupHandle.toLowerCase() === username.toLowerCase();
  const canShowHiveViews = isHiveProfile || !!hivePostsHandle;
  const allowSoftPosts =
    userbaseUser &&
    (userbaseMatch === "hive" || (!isHiveProfile && userbaseMatch === "handle"));
  const {
    posts: softPosts,
    isLoading: softPostsLoading,
  } = useUserbaseSoftPosts(allowSoftPosts ? userbaseUser?.id : null);
  const softSnaps = useMemo(
    () => softPosts.filter((post) => (post as any).__softType === "snap"),
    [softPosts]
  );
  const softPages = useMemo(
    () => softPosts.filter((post) => (post as any).__softType !== "snap"),
    [softPosts]
  );
  const hasSoftSnaps = softSnaps.length > 0;

  // EVM Address Priority:
  // 1. Best linked EVM identity (Hive wallets > Farcaster verified > Custody)
  // 2. Direct EVM address lookup (if username is an address)
  // 3. Legacy Hive profile metadata ethereum_address (fallback)
  const resolvedEthereumAddress =
    evmIdentityAddress ||
    (isEvmAddress ? username : "") ||
    profileData.ethereum_address;

  // When user has linked Hive account, use Hive avatar only if app profile doesn't have one
  const hiveAvatarUrl = hiveIdentityHandle
    ? `https://images.hive.blog/u/${hiveIdentityHandle}/avatar`
    : null;

  const liteProfileData = useMemo<ProfileData>(() => {
    if (userbaseUser) {
      return {
        // Prefer app profile assets; fall back to Hive only if app assets are missing
        profileImage: userbaseUser.avatar_url || hiveAvatarUrl || "",
        coverImage: userbaseUser.cover_url || "",
        website: "",
        name:
          userbaseUser.display_name ||
          userbaseUser.handle ||
          hiveIdentityHandle ||
          username ||
          "Skater",
        followers: 0,
        following: 0,
        location: userbaseUser.location || "",
        about: userbaseUser.bio || "",
        ethereum_address: evmIdentityAddress || "",
        video_parts: [],
        vote_weight: 51,
        vp_percent: "",
        rc_percent: "",
        zineCover: "",
        svs_profile: "",
      };
    }
    if (isEvmAddress) {
      return {
        profileImage: "",
        coverImage: "",
        website: "",
        name: username,
        followers: 0,
        following: 0,
        location: "",
        about: "",
        ethereum_address: username,
        video_parts: [],
        vote_weight: 51,
        vp_percent: "",
        rc_percent: "",
        zineCover: "",
        svs_profile: "",
      };
    }
    // Anonymous visitor viewing a likely-Hive-handle profile (e.g. /user/xvlad)
    // before the Hive RPC call resolves. Use the Hive image gateway as a
    // pre-fetch avatar so the UI doesn't render an empty avatar in prod when
    // the RPC is slow.
    const handleLooksLikeHive =
      !!username && !isEvmAddress && /^[a-z0-9.\-]{3,16}$/i.test(username);
    return {
      profileImage: handleLooksLikeHive
        ? `https://images.hive.blog/u/${username.toLowerCase()}/avatar`
        : "",
      coverImage: "",
      website: "",
      name: username,
      followers: 0,
      following: 0,
      location: "",
      about: "",
      ethereum_address: "",
      video_parts: [],
      vote_weight: 51,
      vp_percent: "",
      rc_percent: "",
      zineCover: "",
      svs_profile: "",
    };
  }, [userbaseUser, evmIdentityAddress, username, isEvmAddress, hiveIdentityHandle, hiveAvatarUrl]);

  const activeProfileData = useMemo(() => {
    if (isHiveProfile) {
      return {
        ...profileData,
        ethereum_address: resolvedEthereumAddress,
      };
    }
    return {
      ...liteProfileData,
      ethereum_address: resolvedEthereumAddress,
    };
  }, [isHiveProfile, profileData, liteProfileData, resolvedEthereumAddress]);

  const resolvedCoverImage = useMemo(() => {
    const hiveCover = profileData.coverImage || "";
    const skateCover = liteProfileData.coverImage || "";
    switch (activeProfileView) {
      case "hive":
        return hiveCover || skateCover;
      case "skate":
        return skateCover || hiveCover;
      case "farcaster":
        // Farcaster protocol doesn't have cover images, use Hive cover as fallback
        return hiveCover || skateCover;
      default:
        return activeProfileData.coverImage;
    }
  }, [activeProfileView, profileData.coverImage, liteProfileData.coverImage, activeProfileData.coverImage]);

  // Build Farcaster profile data from userbase identity if available
  const farcasterProfileData = useMemo(() => {
    if (!farcasterIdentityFid) return null;

    // Extract metadata from the farcaster identity
    const metadata = farcasterIdentity?.metadata || {};

    return {
      fid: parseInt(farcasterIdentityFid, 10),
      username: farcasterIdentityHandle || undefined,
      pfpUrl: metadata.pfp_url || undefined,
      displayName: metadata.display_name || undefined,
      bio: metadata.bio || undefined,
      custody: farcasterIdentity?.address || undefined,
      verifications: metadata.verifications || [],
    };
  }, [farcasterIdentityFid, farcasterIdentityHandle, farcasterIdentity]);

  // Throttled close handler to prevent rapid clicking
  const throttledCloseMagazine = useCallback(() => {
    closeMagazine();
  }, [closeMagazine]);

  // Modal handlers - Stable references to prevent re-renders
  const handleEditModalOpen = useCallback(() => setIsEditModalOpen(true), []);
  const handleEditModalClose = useCallback(() => setIsEditModalOpen(false), []);
  const handleUserbaseEditModalOpen = useCallback(() => setIsUserbaseEditModalOpen(true), []);
  const handleUserbaseEditModalClose = useCallback(() => setIsUserbaseEditModalOpen(false), []);

  // Optimized view mode change handler with debouncing to prevent rapid switches
  const memoizedViewModeChange = useCallback(
    (
      mode: "grid" | "list" | "magazine" | "videoparts" | "snaps" | "casts"
    ) => {
      // Prevent rapid changes
      if (isTransitioning.current) return;

      // Clear previous timer
      if (viewModeTimer.current) {
        clearTimeout(viewModeTimer.current);
      }

      isTransitioning.current = true;

      // Sync profile header view with content tab
      if (mode === "casts") setActiveProfileView("farcaster");
      else if (mode === "snaps" || mode === "grid" || mode === "list" || mode === "magazine") setActiveProfileView("hive");

      // Debounce the view mode change to prevent rapid switching
      viewModeTimer.current = setTimeout(() => {
        // Use requestIdleCallback if available for non-blocking execution
        if (window.requestIdleCallback) {
          window.requestIdleCallback(
            () => {
              handleViewModeChange(mode);
              // Reset transition flag after a brief delay
              setTimeout(() => {
                isTransitioning.current = false;
              }, 100);
            },
            { timeout: 100 }
          );
        } else {
          // Fallback to requestAnimationFrame
          requestAnimationFrame(() => {
            handleViewModeChange(mode);
            setTimeout(() => {
              isTransitioning.current = false;
            }, 100);
          });
        }
      }, 100); // Reduced to 100ms for better responsiveness
    },
    [handleViewModeChange]
  );

  // Memoize video parts props
  const videoPartsProps = useMemo(
    () => ({
      profileData: hiveAccount ? profileData : activeProfileData,
      username: hiveLookupHandle || username,
      onProfileUpdate: updateProfileData,
      // Compare the viewer's Hive account, not profileData.name (the display
      // name), which rarely equals the handle and hid the add/remove buttons.
      isOwner:
        !!viewerHiveUsername &&
        !!hiveLookupHandle &&
        viewerHiveUsername.toLowerCase() === hiveLookupHandle.toLowerCase(),
    }),
    [activeProfileData, hiveAccount, profileData, hiveLookupHandle, username, updateProfileData, viewerHiveUsername]
  );

  // Use ref for debug payload — mutate in-place to keep stable object identity
  // so ProfileHeader's memo comparator (=== check) always passes for debugPayload
  const debugPayloadRef = useRef<Record<string, any>>({});
  Object.assign(debugPayloadRef.current, {
    username,
    viewMode,
    isHiveProfile,
    canShowHiveViews,
    hiveLookupHandle,
    hiveIdentityHandle,
    hivePostsHandle,
    userbaseMatch,
    userbaseUser,
    userbaseIdentities,
    resolvedEthereumAddress,
    hiveAccountName: hiveAccount?.name || null,
    hiveAccountMetadata: hiveAccount?.metadata || null,
    profileData: activeProfileData,
    liteProfileData,
  });

  const headerUsername = useMemo(() => {
    if (isHiveProfile) {
      return hiveLookupHandle || username;
    }
    // Prefer Hive identity handle if available (for app accounts linked to Hive)
    if (hiveIdentityHandle) {
      return hiveIdentityHandle;
    }
    if (userbaseUser?.handle) {
      return userbaseUser.handle;
    }
    return username;
  }, [isHiveProfile, hiveLookupHandle, username, hiveIdentityHandle, userbaseUser?.handle]);

  // Memoize magazine props to prevent ContentViewsWithData re-renders
  const magazineProps = useMemo(
    () => ({
      hiveUsername: hiveLookupHandle || username,
      zineCover: activeProfileData.zineCover,
      userProfileImage: activeProfileData.profileImage,
      displayName: activeProfileData.name,
      userLocation: activeProfileData.location,
    }),
    [hiveLookupHandle, username, activeProfileData.zineCover, activeProfileData.profileImage, activeProfileData.name, activeProfileData.location]
  );

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (viewModeTimer.current) {
        clearTimeout(viewModeTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    // Redirect from Hive-only views if user doesn't have Hive.
    // Wait until the account lookup settles. On a cold cache isLoading
    // starts true; treating that gap as "not a Hive profile" rewrites a
    // snap permalink onto the posts grid before the snap can open.
    if (isLoading) return;
    if (canShowHiveViews || hasSoftSnaps) return;
    if (["snaps", "videoparts", "magazine"].includes(viewMode)) {
      // Prefer casts if Farcaster available, otherwise grid
      if (farcasterIdentityFid) {
        handleViewModeChange("casts");
      } else {
        handleViewModeChange("grid");
      }
    }
  }, [
    isLoading,
    canShowHiveViews,
    hasSoftSnaps,
    viewMode,
    handleViewModeChange,
    farcasterIdentityFid,
  ]);

  const isProfileResolved =
    isHiveProfile || Boolean(userbaseUser) || isEvmAddress;

  if (!isProfileResolved && (!isMounted || isLoading || userbaseLoading)) {
    return (
      <Box
        display="flex"
        justifyContent="center"
        alignItems="center"
        height="100vh"
      >
        <LoadingComponent />
      </Box>
    );
  }

  if (!isProfileResolved && isMounted && !isLoading && !userbaseLoading) {
    return (
      <Box
        display="flex"
        justifyContent="center"
        alignItems="center"
        height="100vh"
      >
        <Alert status="error" borderRadius="md" variant="solid">
          <AlertIcon />
          {error || tCommon("profileNotFound")}
        </Alert>
      </Box>
    );
  }

  return (
    <ErrorBoundaryWithReport>
      <>
      <Center>
        <Container maxW="container.md" p={0} m={0}>
          {/* Main Profile Content */}
          <Box
            id="scrollableDiv"
            color="text"
            maxW="container.lg"
            maxH="100vh"
            overflowY="auto"
            sx={{
              "&::-webkit-scrollbar": { display: "none" },
              scrollbarWidth: "none",
            }}
          >
            {/* Cover Image now integrated into individual profile headers via ProfileHeaderWrapper */}

            {/* Profile Header — follow status isolated in wrapper to prevent parent re-renders */}
            <ProfileHeaderWithFollow
              followTarget={followTarget}
              isHiveProfile={!!isHiveProfile}
              hiveLookupHandle={hiveLookupHandle}
              userbaseUser={userbaseUser ? { id: userbaseUser.id } : null}
              profileData={activeProfileData}
              hiveProfileData={profileData}
              skateProfileData={liteProfileData}
              username={headerUsername}
              onEditModalOpen={handleEditModalOpen}
              onUserbaseEditModalOpen={handleUserbaseEditModalOpen}
              onActiveViewChange={setActiveProfileView}
              onContentViewChange={memoizedViewModeChange}
              debugPayload={debugPayloadRef.current}
              hasHiveProfile={isHiveProfile || !!hiveIdentityHandle}
              hasUserbaseProfile={!!userbaseUser}
              onFollowConfirmed={adjustFollowerCount}
              farcasterProfile={farcasterProfileData}
              userbaseUserId={userbaseUser?.id}
            />

            <PrivateProfileControl author={hivePostsHandle} />
            {/* View Mode Selector */}
            <ViewModeSelector
              viewMode={viewMode}
              onViewModeChange={memoizedViewModeChange}
              isMobile={isMobile}
              hasHiveProfile={canShowHiveViews || hasSoftSnaps}
              hasFarcasterProfile={!!farcasterIdentityFid}
              hasVideoParts={!!activeProfileData.video_parts?.length}
            />

            {/* Content Views — posts fetching isolated in wrapper to prevent parent re-renders */}
            <ContentViewsWithData
              hivePostsHandle={hivePostsHandle}
              viewMode={viewMode}
              softPages={softPages}
              softSnaps={softSnaps}
              softPostsLoading={softPostsLoading}
              videoPartsProps={videoPartsProps}
              username={username}
              snapsUsername={hivePostsHandle || null}
              hasHiveProfile={canShowHiveViews || hasSoftSnaps}
              farcasterFid={farcasterIdentityFid ? parseInt(farcasterIdentityFid, 10) : null}
              farcasterUsername={farcasterIdentityHandle}
              magazineProps={magazineProps}
              closeMagazine={throttledCloseMagazine}
            />

            {/* More From Author - Show on posts view */}
            {viewMode === 'snaps' && (canShowHiveViews || hasSoftSnaps) && (
              <MoreFromAuthor author={hivePostsHandle || username} limit={6} />
            )}
          </Box>
        </Container>
      </Center>

      {/* Edit Profile Modal - Only render when modal is open */}
      {isEditModalOpen && (
        <EditProfile
          isOpen={isEditModalOpen}
          onClose={handleEditModalClose}
          profileData={profileData}
          onProfileUpdate={updateProfileData}
          username={hiveLookupHandle || username}
        />
      )}

      {/* Edit Userbase Profile Modal */}
      {isUserbaseEditModalOpen && userbaseUser && (
        <EditUserbaseProfile
          hiveAuthor={hivePostsHandle || undefined}
          isOpen={isUserbaseEditModalOpen}
          onClose={handleUserbaseEditModalClose}
          profileData={{
            display_name: userbaseUser.display_name,
            handle: userbaseUser.handle,
            avatar_url: userbaseUser.avatar_url,
            cover_url: userbaseUser.cover_url,
            bio: userbaseUser.bio,
            location: userbaseUser.location,
          }}
          onProfileUpdate={refreshUserbaseProfile}
        />
      )}
    </>
    </ErrorBoundaryWithReport>
  );
});

export default ProfilePage;
