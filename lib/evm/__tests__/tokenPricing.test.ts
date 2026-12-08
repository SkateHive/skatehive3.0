/**
 * Unit tests for the ERC-20 pricing helpers used by /api/portfolio.
 * Run with tsx: npx tsx lib/evm/__tests__/tokenPricing.test.ts
 */

import assert from "node:assert/strict";
import {
  COINGECKO_MAX_PER_CHAIN,
  STETH_MAINNET,
  WETH,
  isSpamToken,
  pickContractsToPrice,
  resolveTokenPrice,
} from "../tokenPricing";

const token = (address: string, symbol: string, balance = 10, logo?: string) =>
  ({ address, symbol, name: symbol, balance, logo });

// Spam is a URL in the symbol/name. Real tickers, non-ASCII ones and
// promotional words pass.
assert.equal(isSpamToken({ symbol: "USDC", name: "USD Coin" }), false);
assert.equal(isSpamToken({ symbol: "USD₮0", name: "USD₮0" }), false); // official Arbitrum USDT
assert.equal(isSpamToken({ symbol: "stETH", name: "Liquid staked Ether 2.0" }), false);
assert.equal(isSpamToken({ symbol: "GIFT", name: "Reward Bonus Token" }), false);
assert.equal(isSpamToken({ symbol: "YFI", name: "yearn.finance" }), false);
assert.equal(isSpamToken({ symbol: "CLAIM", name: "Claim Token" }), false);
assert.equal(isSpamToken({ symbol: "USDC", name: "Claim at usdc-bonus.com" }), true);
assert.equal(isSpamToken({ symbol: "Visit https://eth-drop.xyz", name: "x" }), true);
assert.equal(isSpamToken({ symbol: "X", name: "join t.me/airdrop" }), true);

// Spam, dust and WETH never reach CoinGecko; USD₮0 does.
const picked = pickContractsToPrice(
  [
    token("0xa", "AAA"),
    token("0xb", "USD₮0"),
    token("0xc", "go to claim.io"),
    token("0xd", "DUST", 1e-9),
    token(WETH[8453], "WETH"),
  ],
  8453,
  () => 0,
);
assert.deepEqual(picked, ["0xa", "0xb"]);

// Capped; known USD value wins the slots over raw amount, then logo, then balance.
const many = Array.from({ length: 30 }, (_, i) =>
  token(`0x${String(i).padStart(2, "0")}`, `T${i}`, 1000 - i, i === 7 ? "logo.png" : undefined),
);
const prices: Record<string, number> = { "0x29": 5 }; // smallest amount, ~$4.9k value
const capped = pickContractsToPrice(many, 8453, (a) => prices[a] ?? 0);
assert.equal(capped.length, COINGECKO_MAX_PER_CHAIN);
assert.ok(capped.includes("0x29")); // valuable despite the smallest amount
assert.ok(capped.includes("0x07")); // logo
assert.ok(capped.includes("0x00")); // largest amount
assert.ok(!capped.includes("0x28")); // small amount, no value, no logo
assert.deepEqual(capped, [...capped].sort()); // stable order → stable cache key

// Price order: WETH = ETH, then CoinGecko, upstream, stETH ≈ ETH, else 0.
const base = { chainId: 8453, address: "0xa", ethPriceUsd: 3000 };
assert.equal(resolveTokenPrice({ ...base, upstreamUsd: 2, coingeckoUsd: 3 }), 3);
assert.equal(resolveTokenPrice({ ...base, upstreamUsd: 2, coingeckoUsd: undefined }), 2);
assert.equal(resolveTokenPrice({ ...base, upstreamUsd: 0, coingeckoUsd: undefined }), 0);
assert.equal(
  resolveTokenPrice({ ...base, address: WETH[8453], upstreamUsd: 2000, coingeckoUsd: 2900 }),
  3000,
);
assert.equal(
  resolveTokenPrice({ chainId: 1, address: STETH_MAINNET, upstreamUsd: 0, coingeckoUsd: undefined, ethPriceUsd: 3000 }),
  3000,
);
assert.equal(
  resolveTokenPrice({ chainId: 8453, address: STETH_MAINNET, upstreamUsd: 0, coingeckoUsd: undefined, ethPriceUsd: 3000 }),
  0,
);

// A CoinGecko 429 is counted, so the route keeps that answer out of the CDN cache.
void (async () => {
  const { fetchTokenPricesUsd } = await import("../erc20Balances");
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("rate limited", { status: 429 })) as typeof fetch;
  try {
    const r = await fetchTokenPricesUsd(8453, ["0x0000000000000000000000000000000000000001"]);
    assert.deepEqual(r, { prices: {}, failed: 1 });
    globalThis.fetch = (async () => new Response("unknown contract", { status: 400 })) as typeof fetch;
    const unknown = await fetchTokenPricesUsd(8453, ["0x0000000000000000000000000000000000000001"]);
    assert.deepEqual(unknown, { prices: {}, failed: 0 }, "a 400 is permanent, not a failure that blocks caching");
  } finally {
    globalThis.fetch = realFetch;
  }
  console.log("tokenPricing: all assertions passed");
})().catch((e) => { console.error(e); process.exit(1); });
