/**
 * Which on-chain ERC-20s are worth a CoinGecko call, and which price wins.
 *
 * Why: most wallets hold airdropped spam and dust (122 of 138 and 241 of 243
 * tokens on two measured wallets). Pricing every contract on the free
 * CoinGecko API, 10 per call, one call after another, made one Base wallet
 * spend 21 calls with 0 successes (400, then 429) and ~1 s of the route.
 * The upstream (KeepKey/Zapper) already prices most Base tokens, so only the
 * plausible tokens it did not price go to CoinGecko, and only a capped few.
 */

/** Lido stETH tracks ETH ~1:1; used ONLY when no source has a price for it. */
export const STETH_MAINNET = "0xae7ab96520de3a18e5e111b5eaab095312d7fe84";

/** CoinGecko contracts per call and calls per chain. */
export const COINGECKO_BATCH = 10;
export const COINGECKO_MAX_PER_CHAIN = 20;

/** Below this many whole tokens a holding is dust whatever its price. */
const DUST_BALANCE = 1e-6;

// Spam airdrops advertise a site or a claim in the symbol/name.
const SPAM_PATTERN =
  /https?:|www\.|\.(com|io|xyz|org|net|app|finance|site|online|top|live|vip|pro|cc|me|gg|to)\b|t\.me|claim|visit|reward|airdrop|voucher|bonus|gift/i;

export interface PricingCandidate {
  address: string; // lowercase contract
  symbol: string;
  name: string;
  balance: number;
  logo?: string;
}

export function isSpamToken(t: Pick<PricingCandidate, "symbol" | "name">): boolean {
  const text = `${t.symbol} ${t.name}`;
  // Non-printable-ASCII symbols are look-alikes of real tickers (e.g. Cyrillic "USDС").
  return SPAM_PATTERN.test(text) || /[^\x20-\x7e]/.test(t.symbol) || t.symbol === "UNKNOWN";
}

/**
 * Contracts to send to CoinGecko: not already priced upstream, not spam, not
 * dust. Tokens with an Alchemy logo first (known tokens have one, spam rarely
 * does), then the largest balances; capped so one wallet cannot burn the
 * free-tier rate limit. Sorted so the same wallet hits the same cached URLs.
 */
export function pickContractsToPrice(
  tokens: PricingCandidate[],
  hasUpstreamPrice: (address: string) => boolean,
  limit = COINGECKO_MAX_PER_CHAIN,
): string[] {
  return tokens
    .filter((t) => !hasUpstreamPrice(t.address) && !isSpamToken(t) && t.balance >= DUST_BALANCE)
    .sort((a, b) => Number(!!b.logo) - Number(!!a.logo) || b.balance - a.balance)
    .slice(0, limit)
    .map((t) => t.address)
    .sort();
}

/**
 * Price for one on-chain token: the upstream's when it has one, else
 * CoinGecko, else stETH ≈ ETH (explicit approximation), else 0 (unknown,
 * hidden by the client's dust filter).
 */
export function resolveTokenPrice(input: {
  chainId: number;
  address: string;
  upstreamUsd: number;
  coingeckoUsd: number | undefined;
  ethPriceUsd: number;
}): number {
  if (input.upstreamUsd > 0) return input.upstreamUsd;
  if (input.coingeckoUsd && input.coingeckoUsd > 0) return input.coingeckoUsd;
  if (input.chainId === 1 && input.address === STETH_MAINNET && input.ethPriceUsd > 0) {
    return input.ethPriceUsd;
  }
  return 0;
}
