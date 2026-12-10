"use client";

import { useEffect, useMemo, useState } from "react";
import { Box, Button, CloseButton, HStack, Text, useToast } from "@chakra-ui/react";
import { useAioha } from "@aioha/react-ui";
import { useAccount, useEnsAvatar, useEnsName, useSignMessage } from "wagmi";
import { useFarcasterSession } from "@/hooks/useFarcasterSession";
import { useUserbaseAuth } from "@/contexts/UserbaseAuthContext";
import { bootstrapHiveSession, signHiveLoginProof } from "@/lib/userbase/bootstrapHiveSession";
import { bootstrapSession, requestLoginChallenge } from "@/lib/userbase/loginProof";
import { bootstrapFarcasterSession, requestFarcasterProof } from "@/lib/userbase/farcasterProof";

const DISMISSED_KEY = "userbase_signin_offer_dismissed";

/**
 * A Hive account, wallet or Farcaster account is connected but there is no
 * app-account session (e.g. it was restored from a previous visit). Opening
 * one needs the owner's signature, so this offers a "Sign in" that asks for it.
 */
export default function UserbaseWalletBootstrapper() {
  const { aioha, user: hiveUser } = useAioha();
  const { address, isConnected: isEvmConnected } = useAccount();
  const { data: ensName } = useEnsName({ address, chainId: 1 });
  const { data: ensAvatar } = useEnsAvatar({
    name: ensName ?? undefined,
    chainId: 1,
    query: { enabled: !!ensName },
  });
  const { signMessageAsync } = useSignMessage();
  const {
    isAuthenticated: isFarcasterConnected,
    profile: farcasterProfile,
    isRestoring,
  } = useFarcasterSession();
  const { user: userbaseUser, isLoading, refresh } = useUserbaseAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);

  const hiveHandle =
    typeof hiveUser === "string"
      ? hiveUser
      : (hiveUser as any)?.name || (hiveUser as any)?.username || null;
  const evmAddress = address ? address.toLowerCase() : null;
  const farcasterFid =
    farcasterProfile?.fid !== undefined && farcasterProfile?.fid !== null
      ? String(farcasterProfile.fid)
      : null;

  const candidate = useMemo(() => {
    if (hiveHandle) return { key: `hive:${hiveHandle}`, type: "hive" as const, label: `@${hiveHandle}` };
    if (isFarcasterConnected && farcasterFid) {
      return {
        key: `farcaster:${farcasterFid}`,
        type: "farcaster" as const,
        label: farcasterProfile?.username ? `@${farcasterProfile.username}` : `fid ${farcasterFid}`,
      };
    }
    if (isEvmConnected && evmAddress) {
      return {
        key: `evm:${evmAddress}`,
        type: "evm" as const,
        label: ensName || `${evmAddress.slice(0, 6)}…${evmAddress.slice(-4)}`,
      };
    }
    return null;
  }, [hiveHandle, isFarcasterConnected, farcasterFid, farcasterProfile?.username, isEvmConnected, evmAddress, ensName]);

  useEffect(() => {
    try {
      setDismissed(sessionStorage.getItem(DISMISSED_KEY));
    } catch {}
  }, []);

  // Wait a moment so the offer doesn't flash while a login modal is still
  // opening the session itself.
  useEffect(() => {
    setReady(false);
    if (!candidate) return;
    const timer = setTimeout(() => setReady(true), 2000);
    return () => clearTimeout(timer);
  }, [candidate]);

  if (!candidate || !ready || userbaseUser || isLoading || isRestoring || dismissed === candidate.key) {
    return null;
  }

  const dismiss = () => {
    setDismissed(candidate.key);
    try {
      sessionStorage.setItem(DISMISSED_KEY, candidate.key);
    } catch {}
  };

  const signIn = async () => {
    setBusy(true);
    try {
      if (candidate.type === "hive") {
        await bootstrapHiveSession(hiveHandle!, await signHiveLoginProof(aioha, hiveHandle!));
      } else if (candidate.type === "farcaster") {
        const proof = await requestFarcasterProof();
        await bootstrapFarcasterSession(proof, farcasterProfile || {});
      } else {
        const { challenge, message } = await requestLoginChallenge("evm", evmAddress!);
        const signature = await signMessageAsync({ message: message! });
        await bootstrapSession({
          type: "evm",
          identifier: evmAddress,
          handle: ensName || null,
          display_name: ensName || `Wallet ${evmAddress!.slice(0, 6)}`,
          avatar_url: ensAvatar || null,
          metadata: { ens_name: ensName || null },
          challenge,
          signature,
        });
      }
      await refresh();
    } catch (error: any) {
      toast({
        status: "error",
        title: "Sign-in failed",
        description: error?.shortMessage || error?.message || "Please try again.",
        duration: 6000,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box
      position="fixed"
      bottom={{ base: "calc(72px + env(safe-area-inset-bottom))", md: 4 }}
      left="50%"
      transform="translateX(-50%)"
      zIndex={1000}
      w="calc(100% - 32px)"
      maxW="420px"
      bg="background"
      border="1px solid"
      borderColor="border"
      borderRadius="md"
      px={4}
      py={3}
      role="region"
      aria-label="Sign in to Skatehive"
    >
      <HStack spacing={3}>
        <Text fontSize="sm" flex={1}>
          Sign in to Skatehive as {candidate.label}
        </Text>
        <Button size="sm" colorScheme="green" onClick={signIn} isLoading={busy}>
          Sign in
        </Button>
        <CloseButton size="sm" onClick={dismiss} aria-label="Not now" />
      </HStack>
    </Box>
  );
}
