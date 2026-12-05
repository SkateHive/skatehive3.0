/**
 * Which on-chain ERC-20s are worth a CoinGecko call, and which price wins.
 *
 * Why: most wallets hold airdropped spam and dust (122 of 138 and 241 of 243
 * tokens on two measured wallets). Pricing every contract on the free
 * CoinGecko API, 10 per call, one call after another, made one Base wallet
 * spend 21 calls with 0 successes (400, then 429) and ~1 s of the route.
 * Now only a capped few go, the most valuable first; the rest keep the
 * upstream (KeepKey/Zapper) price.
 */

/** Lido stETH tracks ETH ~1:1; used ONLY when no source has a price for it. */
export const STETH_MAINNET = "0xae7ab96520de3a18e5e111b5eaab095312d7fe84";

/** Wrapped ETH is ETH: it takes the route's resolved ETH price, no lookup. */
export const WETH: Record<number, string> = {
  1: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
  8453: "0x4200000000000000000000000000000000000006",
  42161: "0x82af49447d8a07e3bd95bd0d56f35241523fbab1",
};

/** CoinGecko contracts per call and per chain. */
export const COINGECKO_BATCH = 10;
export const COINGECKO_MAX_PER_CHAIN = 20;

/** Below this many whole tokens a holding is dust whatever its price. */
const DUST_BALANCE = 1e-6;

// Spam advertises a link: an explicit URL, or a claim-style call to action
// next to a domain ("Visit usdc-bonus.com to claim"). A bare domain is not
// enough (YFI's on-chain name is "yearn.finance"), nor are words like
// "reward" or non-ASCII tickers (USD₮0, Arbitrum's official USDT).
const LINK_PATTERN = /https?:|www\.|t\.me\//i;
const CALL_TO_ACTION = /\b(claim|visit|redeem|airdrop)\b/i;
const DOMAIN = /\.[a-z]{2,}\b/i;

export interface PricingCandidate {
  address: string; // lowercase contract
  symbol: string;
  name: string;
  balance: number;
  logo?: string;
}

export function isSpamToken(t: Pick<PricingCandidate, "symbol" | "name">): boolean {
  const text = `${t.symbol} ${t.name}`;
  return LINK_PATTERN.test(text) || (CALL_TO_ACTION.test(text) && DOMAIN.test(text));
}

/**
 * Contracts to send to CoinGecko: not WETH, not spam, not dust. Capped so one
 * wallet cannot burn the free-tier rate limit; the slots go to the largest
 * known USD value (upstream price × balance), then tokens with an Alchemy
 * logo, then the largest balance. Sorted so the same wallet hits the same
 * cached URLs.
 */
export function pickContractsToPrice(
  tokens: PricingCandidate[],
  chainId: number,
  knownPriceUsd: (address: string) => number,
  limit = COINGECKO_MAX_PER_CHAIN,
): string[] {
  const value = (t: PricingCandidate) => knownPriceUsd(t.address) * t.balance;
  return tokens
    .filter((t) => t.address !== WETH[chainId] && !isSpamToken(t) && t.balance >= DUST_BALANCE)
    .sort((a, b) => value(b) - value(a) || Number(!!b.logo) - Number(!!a.logo) || b.balance - a.balance)
    .slice(0, limit)
    .map((t) => t.address)
    .sort();
}

/**
 * Price for one on-chain token. WETH = ETH. Otherwise CoinGecko when it
 * answered (the upstream lags: it had ETH at $2,032 against $2,483), else the
 * upstream's price — stale beats USD 0, which would hide a real holding —
 * else stETH ≈ ETH (explicit approximation), else 0 (unknown).
 */
export function resolveTokenPrice(input: {
  chainId: number;
  address: string;
  upstreamUsd: number;
  coingeckoUsd: number | undefined;
  ethPriceUsd: number;
}): number {
  if (input.address === WETH[input.chainId] && input.ethPriceUsd > 0) return input.ethPriceUsd;
  if (input.coingeckoUsd && input.coingeckoUsd > 0) return input.coingeckoUsd;
  if (input.upstreamUsd > 0) return input.upstreamUsd;
  if (input.chainId === 1 && input.address === STETH_MAINNET && input.ethPriceUsd > 0) {
    return input.ethPriceUsd;
  }
  return 0;
}
