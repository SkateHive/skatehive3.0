/**
 * Unit tests for the ERC-20 pricing helpers used by /api/portfolio.
 * Run with tsx: npx tsx lib/evm/__tests__/tokenPricing.test.ts
 */

import assert from "node:assert/strict";
import {
  COINGECKO_MAX_PER_CHAIN,
  STETH_MAINNET,
  isSpamToken,
  pickContractsToPrice,
  resolveTokenPrice,
} from "../tokenPricing";

const token = (address: string, symbol: string, balance = 10, logo?: string) =>
  ({ address, symbol, name: symbol, balance, logo });

// Spam: links, claims, look-alike tickers, missing metadata. Real tickers pass.
assert.equal(isSpamToken({ symbol: "USDC", name: "USD Coin" }), false);
assert.equal(isSpamToken({ symbol: "stETH", name: "Liquid staked Ether 2.0" }), false);
assert.equal(isSpamToken({ symbol: "GNARS", name: "Gnars" }), false);
assert.equal(isSpamToken({ symbol: "USDC", name: "Claim at usdc-bonus.com" }), true);
assert.equal(isSpamToken({ symbol: "Visit eth-drop.xyz", name: "x" }), true);
assert.equal(isSpamToken({ symbol: "USDС", name: "USD Coin" }), true); // Cyrillic С
assert.equal(isSpamToken({ symbol: "UNKNOWN", name: "UNKNOWN" }), true);

// Upstream-priced, spam and dust never reach CoinGecko.
const picked = pickContractsToPrice(
  [
    token("0xa", "AAA"),
    token("0xb", "BBB"),
    token("0xc", "Claim reward"),
    token("0xd", "DUST", 1e-9),
  ],
  (addr) => addr === "0xb",
);
assert.deepEqual(picked, ["0xa"]);

// Capped; tokens with a logo win the slots, then larger balances.
const many = Array.from({ length: 30 }, (_, i) =>
  token(`0x${String(i).padStart(2, "0")}`, `T${i}`, i + 1, i < 5 ? "logo.png" : undefined),
);
const capped = pickContractsToPrice(many, () => false);
assert.equal(capped.length, COINGECKO_MAX_PER_CHAIN);
for (const withLogo of ["0x00", "0x01", "0x02", "0x03", "0x04"]) assert.ok(capped.includes(withLogo));
assert.ok(capped.includes("0x29")); // largest balance without a logo
assert.ok(!capped.includes("0x05")); // smallest balance without a logo
assert.deepEqual(capped, [...capped].sort()); // stable order → stable cache key

// Price order: upstream, CoinGecko, stETH ≈ ETH, else 0 (unknown).
const base = { chainId: 8453, address: "0xa", ethPriceUsd: 3000 };
assert.equal(resolveTokenPrice({ ...base, upstreamUsd: 2, coingeckoUsd: 3 }), 2);
assert.equal(resolveTokenPrice({ ...base, upstreamUsd: 0, coingeckoUsd: 3 }), 3);
assert.equal(resolveTokenPrice({ ...base, upstreamUsd: 0, coingeckoUsd: undefined }), 0);
assert.equal(
  resolveTokenPrice({ chainId: 1, address: STETH_MAINNET, upstreamUsd: 0, coingeckoUsd: undefined, ethPriceUsd: 3000 }),
  3000,
);
assert.equal(
  resolveTokenPrice({ chainId: 8453, address: STETH_MAINNET, upstreamUsd: 0, coingeckoUsd: undefined, ethPriceUsd: 3000 }),
  0,
);

console.log("tokenPricing: all assertions passed");
