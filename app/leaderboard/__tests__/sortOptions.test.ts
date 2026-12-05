/**
 * Unit tests for the leaderboard sort configuration.
 * Run with tsx: npx tsx app/leaderboard/__tests__/sortOptions.test.ts
 */

import assert from "node:assert";
import {
  SORT_OPTIONS,
  SORT_GROUPS,
  getSortConfig,
  isCheckSort,
  rankSkaters,
  summarizeLeaderboard,
  LEADERBOARD_ROWS,
  type SortOption,
} from "../sortOptions";
import { SkaterData } from "@/types/leaderboard";
import { ETH_ADDRESSES } from "@/config/app.config";

const tests: Array<() => void> = [];
let hasFailures = false;

function it(name: string, fn: () => void) {
  tests.push(() => {
    try {
      fn();
      console.log(`  ✅ ${name}`);
    } catch (error) {
      hasFailures = true;
      console.error(`  ❌ ${name}`);
      console.error(`     ${error}`);
    }
  });
}

function skater(overrides: Partial<SkaterData> = {}): SkaterData {
  return {
    id: 1,
    hive_author: "someskater",
    hive_balance: 0,
    hp_balance: 0,
    hbd_balance: 0,
    hbd_savings_balance: 0,
    has_voted_in_witness: false,
    eth_address: ETH_ADDRESSES.ZERO,
    gnars_balance: 0,
    gnars_votes: 0,
    skatehive_nft_balance: 0,
    max_voting_power_usd: 0,
    last_updated: "2026-09-12T00:00:00.000",
    last_post: "2026-09-01T00:00:00.000",
    post_count: 0,
    posts_score: 0,
    snaps_count: 0,
    delegated_curator: 0,
    points: 0,
    giveth_donations_usd: 0,
    giveth_donations_amount: 0,
    ...overrides,
  };
}

console.log("\n📦 leaderboard sort options");

it("every option is unique - a duplicate is what the old list shipped", () => {
  const values = SORT_OPTIONS.map((option) => option.value);
  assert.strictEqual(new Set(values).size, values.length);
});

it("every option sits in a declared group", () => {
  const groups = new Set(SORT_GROUPS.map((entry) => entry.group));
  for (const option of SORT_OPTIONS) {
    assert.ok(groups.has(option.group), `${option.value} has no group shelf`);
  }
});

it("every declared group renders at least one option", () => {
  for (const { group } of SORT_GROUPS) {
    assert.ok(
      SORT_OPTIONS.some((option) => option.group === group),
      `group ${group} would render empty`
    );
  }
});

it("every option carries a label and a description to show", () => {
  for (const option of SORT_OPTIONS) {
    assert.ok(option.labelKey.length > 0, `${option.value} has no label`);
    assert.ok(
      option.descriptionKey.length > 0,
      `${option.value} has no description`
    );
  }
});

it("options that report coverage know how to count it", () => {
  for (const option of SORT_OPTIONS) {
    if (option.coverage === "none") continue;
    assert.strictEqual(
      typeof option.countsSkater,
      "function",
      `${option.value} promises a count it cannot compute`
    );
  }
});

it("getSortConfig finds each option by value", () => {
  for (const option of SORT_OPTIONS) {
    assert.strictEqual(getSortConfig(option.value).value, option.value);
  }
});

it("getSortConfig falls back rather than returning undefined", () => {
  const config = getSortConfig("not-a-sort" as SortOption);
  assert.ok(config);
  assert.strictEqual(config.value, SORT_OPTIONS[0].value);
});

it("only the two checklists are check sorts", () => {
  const checks = SORT_OPTIONS.filter((option) => isCheckSort(option.value));
  assert.deepStrictEqual(
    checks.map((option) => option.value).sort(),
    ["eth", "witness"]
  );
});

console.log("\n📦 coverage counting");

it("a hasValue option counts only skaters above zero", () => {
  const nfts = getSortConfig("nfts");
  assert.strictEqual(nfts.coverage, "hasValue");
  assert.strictEqual(nfts.countsSkater!(skater({ skatehive_nft_balance: 3 })), true);
  assert.strictEqual(nfts.countsSkater!(skater({ skatehive_nft_balance: 0 })), false);
});

it("missing ETH counts the zero address as missing, not as a wallet", () => {
  const eth = getSortConfig("eth");
  assert.strictEqual(eth.coverage, "pending");
  assert.strictEqual(eth.countsSkater!(skater({ eth_address: ETH_ADDRESSES.ZERO })), true);
  assert.strictEqual(eth.countsSkater!(skater({ eth_address: "" })), true);
  assert.strictEqual(
    eth.countsSkater!(skater({ eth_address: "0x1234567890123456789012345678901234567890" })),
    false
  );
});

it("missing witness counts the skaters who have not voted", () => {
  const witness = getSortConfig("witness");
  assert.strictEqual(witness.coverage, "pending");
  assert.strictEqual(witness.countsSkater!(skater({ has_voted_in_witness: false })), true);
  assert.strictEqual(witness.countsSkater!(skater({ has_voted_in_witness: true })), false);
});

it("last updated reports no coverage - it ranks everyone", () => {
  assert.strictEqual(getSortConfig("last_updated").coverage, "none");
});

// 400 skaters with small value ranges, so every sort has ties at the cut.
function crowd(): SkaterData[] {
  let seed = 7;
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  return Array.from({ length: 400 }, (_, i) =>
    skater({
      id: i,
      hive_author: `skater${i}`,
      points: rand(5),
      hp_balance: rand(4),
      max_voting_power_usd: rand(3),
      posts_score: rand(6),
      skatehive_nft_balance: rand(30) === 0 ? 1 : 0,
      gnars_votes: rand(3),
      giveth_donations_usd: rand(10) === 0 ? rand(50) : 0,
      hive_balance: rand(4),
      gnars_balance: rand(20) === 0 ? 2 : 0,
      eth_address: rand(3) === 0 ? "0x" + "1".repeat(40) : ETH_ADDRESSES.ZERO,
      // The API sends null for some donors.
      has_voted_in_witness: rand(3) === 0 ? (null as unknown as boolean) : rand(2) === 0,
      last_updated: `2026-09-${String(1 + rand(9)).padStart(2, "0")}T00:00:00.000`,
    })
  );
}

it("the shipped rows rank every sort exactly like the full list", () => {
  const all = crowd();
  const { rows } = summarizeLeaderboard(all);
  assert.ok(rows.length < all.length, "rows should be a subset");
  for (const option of SORT_OPTIONS) {
    const full = rankSkaters(all, option.value).map((s) => s.id);
    const shipped = rankSkaters(rows, option.value).map((s) => s.id);
    assert.deepStrictEqual(shipped, full, `${option.value} ranks differently`);
  }
});

it("rankSkaters caps at the table size and drops zero values", () => {
  const all = crowd();
  assert.strictEqual(rankSkaters(all, "points").length, LEADERBOARD_ROWS);
  assert.ok(rankSkaters(all, "nfts").every((s) => s.skatehive_nft_balance > 0));
});

it("stats count the full list, not the shipped rows", () => {
  const all = crowd();
  const { stats } = summarizeLeaderboard(all);
  assert.strictEqual(stats.total, all.length);
  assert.strictEqual(stats.scored, all.filter((s) => s.points > 0).length);
  assert.strictEqual(stats.coverage.witness, all.filter((s) => !s.has_voted_in_witness).length);
  assert.strictEqual(stats.coverage.last_updated, undefined);
});

(async () => {
  for (const run of tests) run();
  if (hasFailures) {
    console.error("\n❌ leaderboard sortOptions tests failed\n");
    process.exit(1);
  }
  console.log("\n✅ leaderboard sortOptions tests passed\n");
})();
