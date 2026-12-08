"use client";
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  ReactNode,
  useCallback,
  useMemo,
} from "react";
import { PortfolioData } from "../types/portfolio";
import { localCacheGet, localCacheSet, localCacheDelete } from "@/lib/utils/localCache";
import {
  resolvePortfolioState,
  mergeVerifiedPortfolios,
  type FetchOutcome,
} from "@/lib/utils/portfolioState";

// ── In-memory session cache (prevents duplicate fetches within same page session) ──
const sessionCache = new Map<string, { data: PortfolioData; ts: number }>();
const SESSION_TTL_MS = 5 * 60 * 1000; // 5 min — don't re-fetch within same session

// ── localStorage cache key ──
const lsKey = (address: string) => `portfolio_${address.toLowerCase()}`;
// Show localStorage data up to 24h old while re-fetching in background
const LS_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function getSessionCached(address: string): PortfolioData | null {
  const entry = sessionCache.get(address.toLowerCase());
  if (!entry) return null;
  if (Date.now() - entry.ts > SESSION_TTL_MS) {
    sessionCache.delete(address.toLowerCase());
    return null;
  }
  return entry.data;
}

function setSessionCache(address: string, data: PortfolioData) {
  sessionCache.set(address.toLowerCase(), { data, ts: Date.now() });
}

// ─────────────────────────────────────────────────────────────────────────────

interface PortfolioContextType {
  portfolio: PortfolioData | null;
  farcasterPortfolio: PortfolioData | null;
  farcasterVerifiedPortfolios: Record<string, PortfolioData>;
  aggregatedPortfolio: PortfolioData | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
  /** Bumped by refetch, so data fetched outside the context (the Art tab's NFTs) reloads too. */
  refreshCount: number;
}

export const PortfolioContext = createContext<PortfolioContextType | undefined>(undefined);

interface PortfolioProviderProps {
  children: ReactNode;
  address: string | undefined;
  farcasterAddress?: string | undefined;
  farcasterVerifiedAddresses?: string[];
}

// A cheap signature of a portfolio's *composition*, not just its total. Comparing
// only totalNetWorth was wrong: when a token is sold/moved but the net worth lands
// within a cent (or the fresh list simply differs), the update was skipped and the
// stale token list (e.g. a token the user no longer holds) stayed on screen.
function portfolioSignature(p: PortfolioData | null): string {
  if (!p) return "";
  const tokens = Array.isArray(p.tokens) ? p.tokens : [];
  const parts = tokens
    .map((t: any) => {
      const sym = t?.token?.symbol ?? t?.symbol ?? "";
      const net = t?.network ?? t?.token?.network ?? "";
      const bal = Math.round((t?.token?.balance ?? t?.balance ?? 0) * 1e4);
      return `${sym}@${net}:${bal}`;
    })
    .sort();
  return `${(p.totalNetWorth ?? 0).toFixed(2)}|${tokens.length}|${parts.join(",")}`;
}

// Update the UI whenever the portfolio's total OR its token composition changes.
function portfolioChanged(prev: PortfolioData | null, next: PortfolioData | null): boolean {
  if (!prev && !next) return false;
  if (!prev || !next) return true;
  return portfolioSignature(prev) !== portfolioSignature(next);
}

export function PortfolioProvider({
  children,
  address,
  farcasterAddress,
  farcasterVerifiedAddresses,
}: PortfolioProviderProps) {
  const [portfolio, setPortfolio] = useState<PortfolioData | null>(null);
  const [farcasterPortfolio, setFarcasterPortfolio] = useState<PortfolioData | null>(null);
  const [farcasterVerifiedPortfolios, setFarcasterVerifiedPortfolios] = useState<Record<string, PortfolioData>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Refs mirror current state so fetchAllPortfolios can compare without stale closures.
  const portfolioRef = useRef<PortfolioData | null>(null);
  const farcasterPortfolioRef = useRef<PortfolioData | null>(null);
  const verifiedPortfoliosRef = useRef<Record<string, PortfolioData>>({});
  useEffect(() => { portfolioRef.current = portfolio; }, [portfolio]);
  useEffect(() => { farcasterPortfolioRef.current = farcasterPortfolio; }, [farcasterPortfolio]);
  useEffect(() => { verifiedPortfoliosRef.current = farcasterVerifiedPortfolios; }, [farcasterVerifiedPortfolios]);

  // AbortController ref — cancel in-flight requests if addresses change
  const abortRef = useRef<AbortController | null>(null);

  // Stable key from addresses — prevents refetch when parent re-renders with same values
  const addressKey = useMemo(() => {
    const parts = [
      address || "",
      farcasterAddress || "",
      ...(farcasterVerifiedAddresses || []).slice().sort(),
    ];
    return parts.join("|");
  }, [address, farcasterAddress, farcasterVerifiedAddresses]);

  // Returns an outcome rather than `PortfolioData | null`: a failure used to be
  // indistinguishable from an empty wallet here, and the caller committed both,
  // which is how a network blip blanked a portfolio that was valid in cache.
  const fetchPortfolio = useCallback(
    async (
      walletAddress: string,
      signal: AbortSignal,
      fresh = false
    ): Promise<FetchOutcome<PortfolioData>> => {
      // Session cache — skip network if we already fetched this session
      const inSession = getSessionCached(walletAddress);
      if (inSession) return { status: "success", data: inSession };

      try {
        // The route is cached at the CDN for a minute; a refresh (e.g. after a
        // swap or an Earn deposit) adds a unique query so it skips that cache.
        const url = fresh
          ? `/api/portfolio/${walletAddress}?fresh=${Date.now()}`
          : `/api/portfolio/${walletAddress}`;
        const response = await fetch(url, { signal });
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Failed to fetch portfolio");
        }

        setSessionCache(walletAddress, data);
        localCacheSet(lsKey(walletAddress), data);
        return { status: "success", data };
      } catch (err: any) {
        if (err.name === "AbortError") return { status: "aborted" };
        console.error(`Error fetching portfolio for ${walletAddress}:`, err);
        return {
          status: "failed",
          message: err instanceof Error ? err.message : "Failed to fetch portfolio",
        };
      }
    },
    []
  );

  const fetchAllPortfolios = useCallback(
    async (forceRefresh = false) => {
      if (!address && !farcasterAddress && (!farcasterVerifiedAddresses?.length)) {
        setPortfolio(null);
        setFarcasterPortfolio(null);
        setFarcasterVerifiedPortfolios({});
        return;
      }

      // Cancel any in-flight request
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const { signal } = controller;

      // On force refresh, clear both caches
      if (forceRefresh) {
        if (address) { sessionCache.delete(address.toLowerCase()); localCacheDelete(lsKey(address)); }
        if (farcasterAddress) { sessionCache.delete(farcasterAddress.toLowerCase()); localCacheDelete(lsKey(farcasterAddress)); }
        farcasterVerifiedAddresses?.forEach((a) => { sessionCache.delete(a.toLowerCase()); localCacheDelete(lsKey(a)); });
      }

      setIsLoading(true);
      setError(null);

      try {
        const ethVerifiedAddresses =
          farcasterVerifiedAddresses?.filter(
            (addr) =>
              addr.startsWith("0x") &&
              addr.toLowerCase() !== address?.toLowerCase() &&
              addr.toLowerCase() !== farcasterAddress?.toLowerCase()
          ) || [];

        const idle: FetchOutcome<PortfolioData> = { status: "aborted" };
        const [ethOutcome, fcOutcome, ...verifiedOutcomes] = await Promise.all([
          address ? fetchPortfolio(address, signal, forceRefresh) : Promise.resolve(idle),
          farcasterAddress ? fetchPortfolio(farcasterAddress, signal, forceRefresh) : Promise.resolve(idle),
          ...ethVerifiedAddresses.map((addr) => fetchPortfolio(addr, signal, forceRefresh)),
        ]);

        // Ignore result if request was aborted (component unmounted / addresses changed)
        if (signal.aborted) return;

        // A failed read leaves what is on screen alone. Only a success writes —
        // including a success that is empty, which is a real answer.
        // An address that is GONE is a different case from one that failed to
        // read: unlinking a wallet must clear it, so that path bypasses the
        // keep-what-you-had rule entirely.
        const nextEth = address
          ? resolvePortfolioState(portfolioRef.current, ethOutcome)
          : null;
        const nextFc = farcasterAddress
          ? resolvePortfolioState(farcasterPortfolioRef.current, fcOutcome)
          : null;

        // Only update state when data actually changed — avoids a redundant
        // re-render when fresh API data matches what was already loaded from cache.
        if (portfolioChanged(portfolioRef.current, nextEth)) setPortfolio(nextEth);
        if (portfolioChanged(farcasterPortfolioRef.current, nextFc)) setFarcasterPortfolio(nextFc);

        const merged = mergeVerifiedPortfolios(
          verifiedPortfoliosRef.current,
          ethVerifiedAddresses.map((addr, i) => ({ address: addr, outcome: verifiedOutcomes[i] })),
        );
        // Unchanged rule: verified wallets worth nothing stay hidden.
        const verifiedRecord: Record<string, PortfolioData> = {};
        for (const [addr, p] of Object.entries(merged)) {
          if (p.totalNetWorth > 0) verifiedRecord[addr] = p;
        }
        const prevVerified = verifiedPortfoliosRef.current;
        const verifiedChanged = Object.keys(verifiedRecord).some(
          addr => portfolioChanged(prevVerified[addr] ?? null, verifiedRecord[addr])
        ) || Object.keys(prevVerified).length !== Object.keys(verifiedRecord).length;
        if (verifiedChanged) setFarcasterVerifiedPortfolios(verifiedRecord);

        // Surface the failure without hiding the data it failed to refresh.
        const failures = [ethOutcome, fcOutcome, ...verifiedOutcomes].filter(
          (o): o is { status: "failed"; message: string } => o.status === "failed",
        );
        setError(failures.length > 0 ? failures[0].message : null);
      } catch (err) {
        if (!signal.aborted) {
          setError(err instanceof Error ? err.message : "Unknown error");
        }
      } finally {
        if (!signal.aborted) setIsLoading(false);
      }
    },
    [address, farcasterAddress, farcasterVerifiedAddresses, fetchPortfolio]
  );

  // On address change: show localStorage data immediately, then fetch fresh
  useEffect(() => {
    // Pre-populate state from localStorage so the UI is never blank on refresh
    const ethCached   = address         ? localCacheGet<PortfolioData>(lsKey(address),         LS_MAX_AGE_MS) : null;
    const fcCached    = farcasterAddress ? localCacheGet<PortfolioData>(lsKey(farcasterAddress), LS_MAX_AGE_MS) : null;
    if (ethCached)  setPortfolio(ethCached);
    if (fcCached)   setFarcasterPortfolio(fcCached);

    const verifiedAddresses = (farcasterVerifiedAddresses || []).filter(
      (a) => a.startsWith("0x") &&
        a.toLowerCase() !== address?.toLowerCase() &&
        a.toLowerCase() !== farcasterAddress?.toLowerCase()
    );
    if (verifiedAddresses.length > 0) {
      const cachedVerified: Record<string, PortfolioData> = {};
      verifiedAddresses.forEach((a) => {
        const c = localCacheGet<PortfolioData>(lsKey(a), LS_MAX_AGE_MS);
        if (c) cachedVerified[a] = c;
      });
      if (Object.keys(cachedVerified).length > 0) setFarcasterVerifiedPortfolios(cachedVerified);
    }

    // Then always fetch fresh in the background
    fetchAllPortfolios();
    return () => { abortRef.current?.abort(); };
  }, [addressKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup on unmount
  useEffect(() => {
    return () => { abortRef.current?.abort(); };
  }, []);

  const aggregatedPortfolio = useMemo((): PortfolioData | null => {
    if (!portfolio && !farcasterPortfolio && Object.keys(farcasterVerifiedPortfolios).length === 0)
      return null;

    const toArray = (value: any[] | undefined): any[] => (Array.isArray(value) ? value : []);

    const tagToken = (
      token: any,
      source: "ethereum" | "farcaster" | "verified",
      sourceAddress: string
    ) => ({ ...token, source, sourceAddress });

    const combinedTokens = [
      ...toArray(portfolio?.tokens).map((t) => tagToken(t, "ethereum", address || "")),
      ...toArray(farcasterPortfolio?.tokens).map((t) => tagToken(t, "farcaster", farcasterAddress || "")),
      ...Object.entries(farcasterVerifiedPortfolios).flatMap(([addr, p]) =>
        toArray(p.tokens).map((t) => tagToken(t, "verified", addr))
      ),
    ];

    const combinedNfts = [
      ...toArray(portfolio?.nfts),
      ...toArray(farcasterPortfolio?.nfts),
      ...Object.values(farcasterVerifiedPortfolios).flatMap((p) => toArray(p.nfts)),
    ];

    const sum = (key: keyof PortfolioData) =>
      (portfolio?.[key] as number || 0) +
      (farcasterPortfolio?.[key] as number || 0) +
      Object.values(farcasterVerifiedPortfolios).reduce((s, p) => s + (p[key] as number || 0), 0);

    return {
      totalNetWorth: sum("totalNetWorth"),
      totalBalanceUsdTokens: sum("totalBalanceUsdTokens"),
      totalBalanceUSDApp: sum("totalBalanceUSDApp"),
      nftUsdNetWorth: {
        ...(portfolio?.nftUsdNetWorth || {}),
        ...(farcasterPortfolio?.nftUsdNetWorth || {}),
        ...Object.values(farcasterVerifiedPortfolios).reduce(
          (acc, p) => ({ ...acc, ...(p.nftUsdNetWorth || {}) }),
          {}
        ),
      },
      tokens: combinedTokens,
      nfts: combinedNfts,
      walletUsd: sum("walletUsd"),
      defiUsd: sum("defiUsd"),
      defi: {
        positions: [portfolio, farcasterPortfolio, ...Object.values(farcasterVerifiedPortfolios)]
          .flatMap((p) => p?.defi?.positions ?? []),
        totalUSD: sum("defiUsd"),
        errors: [portfolio, farcasterPortfolio, ...Object.values(farcasterVerifiedPortfolios)]
          .flatMap((p) => p?.defi?.errors ?? []),
      },
      tokenReadErrors: [portfolio, farcasterPortfolio, ...Object.values(farcasterVerifiedPortfolios)]
        .flatMap((p) => p?.tokenReadErrors ?? []),
    };
  }, [portfolio, farcasterPortfolio, farcasterVerifiedPortfolios, address, farcasterAddress]);

  const [refreshCount, setRefreshCount] = useState(0);

  const contextValue = useMemo(
    () => ({
      portfolio,
      farcasterPortfolio,
      farcasterVerifiedPortfolios,
      aggregatedPortfolio,
      isLoading,
      error,
      // refetch always bypasses cache
      refetch: () => {
        setRefreshCount((n) => n + 1);
        fetchAllPortfolios(true);
      },
      refreshCount,
    }),
    [portfolio, farcasterPortfolio, farcasterVerifiedPortfolios, aggregatedPortfolio, isLoading, error, fetchAllPortfolios, refreshCount]
  );

  return (
    <PortfolioContext.Provider value={contextValue}>
      {children}
    </PortfolioContext.Provider>
  );
}

export function usePortfolioContext() {
  const context = useContext(PortfolioContext);
  if (context === undefined) {
    throw new Error("usePortfolioContext must be used within a PortfolioProvider");
  }
  return context;
}
