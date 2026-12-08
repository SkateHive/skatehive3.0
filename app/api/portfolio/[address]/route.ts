import { NextRequest, NextResponse } from 'next/server';
import { type Address } from "viem";
import { ETH_ADDRESSES } from "@/config/app.config";
import {
  fetchNativeEthBalances,
  type NativeEthBalance,
} from "@/lib/evm/nativeEthBalances";
import {
  fetchErc20Balances,
  fetchTokenPricesUsd,
  type Erc20Balance,
} from "@/lib/evm/erc20Balances";
import { pickContractsToPrice, resolveTokenPrice } from "@/lib/evm/tokenPricing";
import { fetchDefiPositions } from "@/lib/evm/defiPositions";
import {
  fetchCoinGeckoEthPriceUsd,
  resolveEthPriceUsd,
} from "@/lib/evm/ethPriceUsd";

const SUPPORTED_NATIVE_ETH_CHAIN_IDS = new Set([1, 8453, 42161]);

function createNativeEthToken(balance: NativeEthBalance, price: number) {
  const now = new Date().toISOString();
  const balanceUSD = balance.balance * price;
  const tokenId = `eip155:${balance.chainId}/slip44:60`;

  return {
    address: ETH_ADDRESSES.ZERO,
    assetCaip: tokenId,
    key: tokenId,
    network: balance.network,
    token: {
      address: ETH_ADDRESSES.ZERO,
      balance: balance.balance,
      balanceRaw: balance.balanceRaw,
      balanceUSD,
      canExchange: false,
      coingeckoId: "ethereum",
      createdAt: now,
      decimals: 18,
      externallyVerified: true,
      hide: false,
      holdersEnabled: false,
      id: tokenId,
      label: null,
      name: "Ethereum",
      networkId: balance.chainId,
      price,
      priceUpdatedAt: now,
      status: "active",
      symbol: "ETH",
      totalSupply: "0",
      updatedAt: now,
      verified: true,
    },
    updatedAt: now,
  };
}

function isSupportedNativeEthToken(token: {
  token: { networkId: number; symbol: string };
}) {
  return (
    token.token.symbol.toUpperCase() === "ETH" &&
    SUPPORTED_NATIVE_ETH_CHAIN_IDS.has(token.token.networkId)
  );
}

// Fetch NFTs from Alchemy API (Base chain only). null = the lookup failed.
async function fetchAlchemyNFTs(address: string, apiKey: string): Promise<any[] | null> {
  try {
    const url = `https://base-mainnet.g.alchemy.com/nft/v3/${apiKey}/getNFTsForOwner?owner=${address}&withMetadata=true&pageSize=100`;
    const response = await fetch(url);
    
    if (!response.ok) {
      console.error(`Alchemy API error: ${response.status}`);
      return null;
    }

    const data = await response.json();
    
    if (!data.ownedNfts || !Array.isArray(data.ownedNfts)) {
      return [];
    }

    // Transform Alchemy NFT format to KeepKey format
    return data.ownedNfts.map((nft: any) => {
      // pngUrl/thumbnailUrl = Alchemy CDN render (always a proper image)
      // cachedUrl = Alchemy cache (may expire or return api.zora.co renderer)
      // raw metadata image = direct IPFS/HTTP URL from token metadata
      // originalUrl = last resort (may be api.zora.co renderer or IPFS)
      const rawImage = nft.raw?.metadata?.image || '';
      const isZoraRenderer = (url: string) => url.includes('api.zora.co');
      const imageUrl =
        nft.image?.pngUrl ||
        nft.image?.thumbnailUrl ||
        (nft.image?.cachedUrl && !isZoraRenderer(nft.image.cachedUrl) ? nft.image.cachedUrl : '') ||
        (!isZoraRenderer(rawImage) ? rawImage : '') ||
        nft.image?.cachedUrl ||
        rawImage ||
        nft.image?.originalUrl ||
        '';

      return {
      tokenId: nft.tokenId || '0',
      rarityRank: null,
      token: {
        name: nft.name || nft.title || '',
        medias: imageUrl ? [{ url: imageUrl }] : [],
        estimatedValueEth: '0',
        collection: {
          name: nft.contract?.name || nft.contract?.openSeaMetadata?.collectionName || 'Unknown Collection',
          address: nft.contract?.address?.toLowerCase() || '',
          network: 'base',
          floorPriceEth: nft.contract?.openSeaMetadata?.floorPrice?.toString() || '0',
        },
      },
    };
    });
  } catch (error) {
    console.error('Error fetching Base NFTs from Alchemy:', error);
    return null;
  }
}

// Same pattern as skatehive-api's src/lib/cdn-cache.ts. The response is
// public on-chain data keyed by the address in the URL, and the route reads no
// cookie or auth header. stale-while-revalidate costs one run per 60 s window,
// the same as a miss, so it does not add function executions.
const CDN_CACHE = "s-maxage=60, stale-while-revalidate=300";
const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=0, must-revalidate",
  "CDN-Cache-Control": CDN_CACHE,
  "Vercel-CDN-Cache-Control": CDN_CACHE,
};

// KeepKey/Zapper: tokens on other chains, prices, NFTs. `ok: false` keeps the
// degraded answer out of the CDN cache.
async function fetchKeepKeyPortfolio(address: string) {
  try {
    const response = await fetch(`https://api.keepkey.info/api/v1/zapper/portfolio/${address}`, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; SkateHive/1.0)'
      }
    });

    if (!response.ok) {
      throw new Error(`API responded with status ${response.status}`);
    }

    const contentType = response.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      throw new Error('API did not return JSON data');
    }

    const data: unknown = await response.json();
    const rawData = data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
    return { ok: true, rawData };
  } catch (error) {
    console.error("[Portfolio API] KeepKey lookup failed:", error);
    return { ok: false, rawData: {} as Record<string, unknown> };
  }
}

function normalizeNetworkName(raw: unknown): string {
  const n = String(raw ?? "").toLowerCase();
  if (n === "eth" || n === "mainnet" || n.includes("ethereum")) return "ethereum";
  if (n.includes("arbitrum")) return "arbitrum";
  if (n.includes("base")) return "base";
  return n;
}

function upstreamTokens(rawData: Record<string, unknown>): any[] {
  const rawBalances = Array.isArray(rawData.balances) ? rawData.balances : [];
  const rawTokens = Array.isArray(rawData.tokens) ? rawData.tokens : [];
  return [...rawBalances, ...rawTokens];
}

function upstreamEthPriceUsd(combinedTokens: any[]): number | null {
  const price = combinedTokens.reduce((price: number, token: any) => {
    if (price > 0) return price;
    const symbol = (token.symbol || token.ticker || "").toLowerCase();
    const tokenPrice = Number(token.priceUsd ?? token.price ?? 0);
    return symbol === "eth" && tokenPrice > 0 ? tokenPrice : 0;
  }, 0);
  return price > 0 ? price : null;
}

// Merge KeepKey NFTs with Alchemy Base NFTs
function transformNfts(allNfts: any[], ethPriceUsd: number) {
  return allNfts.map((nft: any) => {
    // Alchemy NFTs are already shaped as { token: { medias, ... } }
    // KeepKey NFTs may have medias at root or inside token
    const medias: { url: string }[] =
      nft.token?.medias ||
      nft.medias ||
      (nft.image?.cachedUrl ? [{ url: nft.image.cachedUrl }] : []) ||
      [];

    const estimatedUsd = Number(nft.estimatedValue?.valueUsd ?? 0);
    const estimatedEthFromToken = Number(nft.token?.estimatedValueEth ?? 0);
    const estimatedEth = estimatedUsd > 0 && ethPriceUsd > 0 
      ? estimatedUsd / ethPriceUsd 
      : estimatedEthFromToken;
    const estimatedEthString = estimatedEth.toString();

    const collectionSrc = nft.collection || nft.token?.collection || {};
    const floorEth = nft.token?.collection?.floorPriceEth || collectionSrc.floorPriceEth || estimatedEthString;

    // Normalize raw network strings → simple lowercase names Zapper/OpenSea understand
    const rawNetwork = collectionSrc.network || nft.token?.collection?.network || "";
    const normalizeNetwork = (raw: string) => {
      const n = raw.toLowerCase();
      if (n.includes("base")) return "base";
      if (n.includes("arbitrum")) return "arbitrum";
      if (n.includes("optimism")) return "optimism";
      if (n.includes("polygon")) return "polygon";
      if (n.includes("ethereum") || n.includes("eth")) return "ethereum";
      return raw.toLowerCase();
    };

    return {
      tokenId: nft.tokenId,
      rarityRank: nft.rarityRank,
      token: {
        name: nft.token?.name || nft.name || "",
        medias,
        estimatedValueEth: estimatedEthString,
        collection: {
          name: collectionSrc.name || nft.token?.collection?.name || "Unknown Collection",
          address: collectionSrc.address || nft.token?.collection?.address || "",
          network: normalizeNetwork(rawNetwork),
          floorPriceEth: floorEth,
        },
      },
    };
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ address: string }> }
) {
  const { address } = await params;

  if (!address) {
    return NextResponse.json(
      { message: 'Address is required' },
      { status: 400 }
    );
  }

  // Validate: must be a 0x EVM address (42 chars) or a valid Hive username (3-16 chars, a-z0-9.-_)
  const isEvmAddress = /^0x[0-9a-fA-F]{40}$/.test(address);
  const isHiveUsername = /^[a-z][a-z0-9\-\.]{2,15}$/.test(address);
  if (!isEvmAddress && !isHiveUsername) {
    return NextResponse.json({ error: "Invalid address format" }, { status: 400 });
  }

  try {
    const alchemyApiKey =
      process.env.ALCHEMY_API_KEY || process.env.NEXT_PUBLIC_ALCHEMY_KEY;

    // Art tab only: NFTs are ~0.5 MB and up to 1.2 s from Alchemy, and nothing
    // else in the wallet reads them, so the main response leaves them out.
    // Same sources as before (KeepKey NFTs, e.g. mainnet Gnars, plus Alchemy
    // Base); cached only when both answered.
    if (request.nextUrl.searchParams.get("only") === "nfts") {
      if (!alchemyApiKey) console.warn('[Portfolio API] NEXT_PUBLIC_ALCHEMY_KEY not found in env');
      const [keepkey, baseNFTs, coingeckoEthPriceUsd] = await Promise.all([
        fetchKeepKeyPortfolio(address),
        alchemyApiKey ? fetchAlchemyNFTs(address, alchemyApiKey) : Promise.resolve(null),
        fetchCoinGeckoEthPriceUsd(),
      ]);
      const ethPrice = resolveEthPriceUsd({
        coingeckoUsd: coingeckoEthPriceUsd,
        upstreamUsd: upstreamEthPriceUsd(upstreamTokens(keepkey.rawData)),
      });
      // Both sources down: an error, so the Art tab doesn't claim the wallet has no NFTs.
      if (!keepkey.ok && !baseNFTs) {
        return NextResponse.json({ message: "Failed to load NFTs" }, { status: 502 });
      }
      const rawNfts = Array.isArray(keepkey.rawData.nfts) ? keepkey.rawData.nfts : [];
      return NextResponse.json(
        { nfts: transformNfts([...rawNfts, ...(baseNFTs ?? [])], ethPrice.priceUsd ?? 0) },
        { headers: keepkey.ok && baseNFTs && coingeckoEthPriceUsd !== null ? CACHE_HEADERS : undefined },
      );
    }

    const keepkeyPromise = fetchKeepKeyPortfolio(address);

    // Independent sources start together; each keeps its own error handling.
    const nativeBalancesPromise = isEvmAddress
      ? fetchNativeEthBalances(address as Address, alchemyApiKey)
      : Promise.resolve([]);
    // Always: WETH and stETH are priced from it even with no native ETH (fetch-cached for 60 s).
    const coingeckoEthPricePromise = fetchCoinGeckoEthPriceUsd();
    const erc20Promise = isEvmAddress
      ? fetchErc20Balances(address as Address, alchemyApiKey)
      : Promise.resolve([]);
    // DeFi reads start now too; their deposit-token price waits for the
    // merged wallet list below (see priceFor).
    let walletPricesReady!: (prices: { tokens: any[]; ethPriceUsd: number }) => void;
    const walletPrices = new Promise<{ tokens: any[]; ethPriceUsd: number }>((resolve) => {
      walletPricesReady = resolve;
    });
    const STABLE_USD = new Set(["usdc", "usdt", "dai"]);
    const priceFor = async (tokenAddress: string, symbol: string): Promise<number> => {
      const { tokens, ethPriceUsd } = await walletPrices;
      const hit = tokens.find(
        (t: any) => normalizeNetworkName(t.network) === "ethereum" && String(t.address).toLowerCase() === tokenAddress.toLowerCase(),
      );
      const listed = Number(hit?.token?.price ?? 0);
      if (listed > 0) return listed;
      if (symbol.toLowerCase() === "steth" && ethPriceUsd > 0) return ethPriceUsd; // explicit ≈1:1 approximation
      if (STABLE_USD.has(symbol.toLowerCase())) return 1; // explicit stablecoin approximation
      return 0;
    };
    const defiPromise = isEvmAddress
      ? fetchDefiPositions(address as Address, alchemyApiKey, priceFor)
      : Promise.resolve({ positions: [], totalUSD: 0, errors: [] });

    const [keepkey, nativeBalances, coingeckoEthPriceUsd, erc20Results] = await Promise.all([
      keepkeyPromise,
      nativeBalancesPromise,
      coingeckoEthPricePromise,
      erc20Promise,
    ]);
    const rawData = keepkey.rawData;

    const addressLower = address.toLowerCase();
    const combinedTokens = upstreamTokens(rawData);

    const parseNetworkId = (networkId: unknown): number => {
      if (typeof networkId === "number") {
        return networkId;
      }

      if (typeof networkId === "string") {
        const parts = networkId.split(":");
        const lastPart = parts[parts.length - 1];
        const parsed = parseInt(lastPart, 10);
        return Number.isNaN(parsed) ? 1 : parsed;
      }

      return 1;
    };

    const transformedTokens = combinedTokens.map((token: any, index: number) => {
      const tokenAddress = token.tokenAddress || token.address || "";
      const network = token.chain || token.network || "ethereum";
      const tokenId = token.key || token.id || `${network}-${tokenAddress}-${index}`;
      const balance = Number(token.balance || 0);
      const balanceUSD = Number(token.valueUsd ?? token.balanceUSD ?? 0);
      const price = Number(token.priceUsd ?? token.price ?? 0);
      const decimals = Number(token.decimals ?? 18);
      const symbol = token.symbol || token.ticker || "UNKNOWN";
      const name = token.name || symbol;
      const now = new Date().toISOString();

      return {
        address: tokenAddress,
        assetCaip: token.caip || token.assetCaip || "",
        key: tokenId,
        network,
        token: {
          address: tokenAddress,
          balance,
          balanceRaw: token.balanceRaw || "0",
          balanceUSD,
          canExchange: false,
          coingeckoId: "",
          createdAt: now,
          decimals,
          externallyVerified: false,
          hide: false,
          holdersEnabled: false,
          id: tokenId,
          label: null,
          name,
          networkId: parseNetworkId(token.networkId),
          price,
          priceUpdatedAt: now,
          status: "active",
          symbol,
          totalSupply: "0",
          updatedAt: now,
          verified: false,
        },
        updatedAt: now,
      };
    });

    const fundedNativeBalances = nativeBalances.filter((balance) => balance.balance > 0);
    // Price source order matches lib/evm/tokenPricing.ts: CoinGecko wins, the upstream
    // indexer is only the fallback. It used to be the other way round — the
    // upstream price short-circuited CoinGecko whenever it was above zero, and
    // it was stale enough to report ETH near $2,032 against a $2,483 market.
    const ethPrice = resolveEthPriceUsd({
      coingeckoUsd: coingeckoEthPriceUsd,
      upstreamUsd: upstreamEthPriceUsd(combinedTokens),
    });
    // Downstream approximations (stETH≈ETH, NFT floor in ETH) all guard on
    // `> 0`, so an undeterminable price reaches them as 0 meaning "unknown".
    const ethPriceUsd = ethPrice.priceUsd ?? 0;
    const tokenReadErrors: { label: string; message: string }[] = [];
    // No price from any source: emit no ETH line at all rather than a $0.00 one
    // for a balance that is really there. Same rule the DeFi positions follow.
    const nativeEthTokens = ethPrice.priceUsd === null
      ? []
      : fundedNativeBalances.map((balance) =>
          createNativeEthToken(balance, ethPrice.priceUsd as number),
        );
    if (fundedNativeBalances.length > 0 && ethPrice.priceUsd === null) {
      const totalEth = fundedNativeBalances.reduce((sum, b) => sum + b.balance, 0);
      const chains = fundedNativeBalances.map((b) => b.network).join(", ");
      console.error(
        `[Portfolio API] ETH price unavailable from CoinGecko and upstream — ` +
          `${totalEth} ETH on ${chains} left unpriced for ${address}`,
      );
      tokenReadErrors.push({
        label: "ETH",
        message: `${totalEth} ETH (${chains})`,
      });
    }
    const indexedNativeEthUsd = transformedTokens
      .filter(isSupportedNativeEthToken)
      .reduce(
        (sum: number, token: { token: { balanceUSD: number } }) =>
          sum + token.token.balanceUSD,
        0,
      );
    // ── ERC-20 from the chain (Alchemy), merged over the upstream ──────────
    // Same idea as the native-ETH override above: the upstream is stale and
    // has no mainnet ERC-20 coverage (it missed 1.01 stETH ≈ $2.4k on the
    // treasury Safe). Rules: on-chain wins per (chain, contract); upstream-only
    // tokens are kept; a failed chain keeps upstream untouched for that chain.
    const erc20ToToken = (t: Erc20Balance) => {
      const now = new Date().toISOString();
      const id = `${t.network}-${t.address}`;
      return {
        address: t.address,
        assetCaip: `eip155:${t.chainId}/erc20:${t.address}`,
        key: id,
        network: t.network,
        token: {
          address: t.address,
          balance: t.balance,
          balanceRaw: t.balanceRaw,
          balanceUSD: t.balanceUSD,
          canExchange: false,
          coingeckoId: "",
          createdAt: now,
          decimals: t.decimals,
          externallyVerified: false,
          hide: false,
          holdersEnabled: false,
          id,
          label: null,
          name: t.name,
          networkId: t.chainId,
          price: t.price,
          priceUpdatedAt: now,
          status: "active",
          symbol: t.symbol,
          totalSupply: "0",
          updatedAt: now,
          verified: false,
          ...(t.logo ? { imageUrlV2: t.logo } : {}),
        },
        updatedAt: now,
      };
    };
    const upstreamErc20 = transformedTokens.filter(
      (token: Parameters<typeof isSupportedNativeEthToken>[0]) =>
        !isSupportedNativeEthToken(token),
    );
    const tokenKey = (network: unknown, addr: unknown) => `${normalizeNetworkName(network)}:${String(addr ?? "").toLowerCase()}`;
    const byKey = new Map<string, any>();
    for (const token of upstreamErc20) byKey.set(tokenKey(token.network, token.address), token);
    const upstreamPrice = (network: unknown, addr: unknown) =>
      Number(byKey.get(tokenKey(network, addr))?.token?.price ?? 0);
    // CoinGecko for the most valuable plausible tokens (capped), chains in parallel.
    const okResults = erc20Results.filter((r) => r.ok); // failed chain: keep upstream, never zero
    const coingeckoPrices = await Promise.all(
      okResults.map((r) =>
        fetchTokenPricesUsd(
          r.chainId,
          pickContractsToPrice(r.tokens, r.chainId, (addr) => upstreamPrice(r.network, addr)),
        ),
      ),
    );
    let onChainOverrides = 0;
    let onChainNew = 0;
    okResults.forEach((result, i) => {
      for (const t of result.tokens) {
        const k = tokenKey(t.network, t.address);
        if (byKey.has(k)) onChainOverrides++; else onChainNew++;
        // Balance always from chain. Price: WETH = ETH; else CoinGecko when it
        // answered; else the upstream's (stale beats USD 0, which would hide a
        // real holding behind the dust filter). See resolveTokenPrice.
        const price = resolveTokenPrice({
          chainId: t.chainId,
          address: t.address,
          upstreamUsd: upstreamPrice(t.network, t.address),
          coingeckoUsd: coingeckoPrices[i].prices[t.address],
          ethPriceUsd,
        });
        byKey.set(k, erc20ToToken({ ...t, price, balanceUSD: t.balance * price }));
      }
    });
    console.info(
      `[Portfolio API] ERC-20 merge for ${address}: upstream=${upstreamErc20.length} ` +
        erc20Results.map((r) => `${r.network}:${r.ok ? r.tokens.length : "FAILED"}`).join(",") +
        ` → overrides=${onChainOverrides} new=${onChainNew}` +
        ` coingecko=${coingeckoPrices.map((p) => Object.keys(p.prices).length).join(",")}`,
    );
    const mergedTokens = [...byKey.values(), ...nativeEthTokens];
    walletPricesReady({ tokens: mergedTokens, ethPriceUsd });

    // ── DeFi positions (claims against protocols, read from protocol state) ──
    // Not double-counted: the Morpheus pool holds the stETH itself, so it is
    // absent from the wallet token list above by construction. Price per
    // deposit token: priceFor above — the merged wallet token list for the
    // same mainnet contract; else explicit fallbacks, stETH ≈ ETH (rebasing,
    // ~1:1) and USD stablecoins = $1. Anything else: unknown (0) → the
    // position becomes a read error, never a $0 line.
    const defi = await defiPromise;
    if (defi.errors.length) console.error(`[Portfolio API] DeFi read errors for ${address}:`, defi.errors.map((e) => `${e.label}: ${e.message}`).join(" | "));
    const nativeEthUsd = nativeEthTokens.reduce(
      (sum, token) => sum + token.token.balanceUSD,
      0,
    );

    const indexedTokenTotal = Number(
      rawData.totalBalanceUsdTokens ??
        transformedTokens.reduce(
          (sum: number, token: any) => sum + (token.token.balanceUSD || 0),
          0
        )
    );
    // Token total = what the list actually shows (on-chain native + merged
    // ERC-20), not the upstream's stale figure.
    const totalBalanceUsdTokens = Math.max(
      0,
      mergedTokens.reduce((sum: number, token: any) => sum + (Number(token.token?.balanceUSD) || 0), 0),
    );
    const totalBalanceUSDApp = Number(rawData.totalBalanceUSDApp ?? 0);
    const indexedNetWorth = Number(
      rawData.totalNetWorth ?? indexedTokenTotal + totalBalanceUSDApp,
    );
    const walletUsd = Math.max(0, indexedNetWorth - indexedTokenTotal + totalBalanceUsdTokens);
    // Total = in wallet + in DeFi (shared definition across SkateHive/Gnars/SOPA).
    const totalNetWorth = walletUsd + defi.totalUSD;

    const transformedData = {
      totalNetWorth,
      totalBalanceUsdTokens,
      totalBalanceUSDApp,
      nftUsdNetWorth: rawData.nftUsdNetWorth || { [addressLower]: "0" },
      tokens: mergedTokens,
      walletUsd,
      defiUsd: defi.totalUSD,
      defi,
      // Balances read from the chain that no source could price. Rendered as a
      // failure in the wallet — they are deliberately absent from the totals
      // above rather than counted as $0.
      tokenReadErrors,
      // Fetched separately by the Art tab: /api/portfolio/<address>?only=nfts
      nfts: [],
    };

    // Only a complete answer goes to the CDN; a partial one would stick for a minute.
    const complete =
      keepkey.ok &&
      erc20Results.every((r) => r.ok) &&
      (!isEvmAddress || nativeBalances.length === SUPPORTED_NATIVE_ETH_CHAIN_IDS.size) &&
      defi.errors.length === 0 &&
      tokenReadErrors.length === 0 &&
      coingeckoEthPriceUsd !== null &&
      coingeckoPrices.every((p) => p.failed === 0); // a 429 leaves upstream prices: do not cache those
    return NextResponse.json(transformedData, {
      headers: complete ? CACHE_HEADERS : undefined,
    });
  } catch (error) {
    console.error('Error fetching portfolio:', error);

    // Return properly formatted mock data for development purposes
    const mockData = {
      totalNetWorth: 0,
      totalBalanceUsdTokens: 0,
      totalBalanceUSDApp: 0,
      nftUsdNetWorth: {},
      tokens: [],
      nfts: [],
    };
    
    return NextResponse.json(mockData);
  }
}
