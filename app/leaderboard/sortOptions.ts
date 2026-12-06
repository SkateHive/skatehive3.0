import { SkaterData } from "@/types/leaderboard";
import { ETH_ADDRESSES } from "@/config/app.config";

export type SortOption =
  | "points"
  | "power"
  | "posts"
  | "nfts"
  | "gnars"
  | "donations"
  | "hive"
  | "eth"
  | "gnars_balance"
  | "witness"
  | "last_updated";

/** Which shelf of the dropdown an option sits on. */
export type SortGroup = "ranking" | "holdings" | "checks" | "data";

/**
 * How the helper line under the dropdown counts the skaters an option is
 * actually about:
 *   - "hasValue"  -> "18 of 1860 skaters have a value here"
 *   - "pending"   -> "1656 skaters still pending"
 *   - "none"      -> no count (the option ranks everyone)
 */
export type SortCoverage = "hasValue" | "pending" | "none";

export interface SortOptionConfig {
  value: SortOption;
  group: SortGroup;
  /** i18n key for the dropdown label, under `leaderboard.` */
  labelKey: string;
  /** i18n key for the one-line explanation shown under the dropdown. */
  descriptionKey: string;
  coverage: SortCoverage;
  /** Counts the skaters the helper line reports on. */
  countsSkater?: (skater: SkaterData) => boolean;
}

const hasEthAddress = (skater: SkaterData) =>
  Boolean(skater.eth_address && skater.eth_address !== ETH_ADDRESSES.ZERO);

export const SORT_OPTIONS: SortOptionConfig[] = [
  {
    value: "points",
    group: "ranking",
    labelKey: "points",
    descriptionKey: "descPoints",
    coverage: "hasValue",
    countsSkater: (s) => s.points > 0,
  },
  {
    value: "power",
    group: "ranking",
    labelKey: "power",
    descriptionKey: "descPower",
    coverage: "hasValue",
    countsSkater: (s) => s.hp_balance + s.max_voting_power_usd > 0,
  },
  {
    value: "posts",
    group: "ranking",
    labelKey: "postScore",
    descriptionKey: "descPosts",
    coverage: "hasValue",
    countsSkater: (s) => s.posts_score > 0,
  },
  {
    value: "nfts",
    group: "holdings",
    labelKey: "skatehiveNfts",
    descriptionKey: "descNfts",
    coverage: "hasValue",
    countsSkater: (s) => s.skatehive_nft_balance > 0,
  },
  {
    value: "gnars_balance",
    group: "holdings",
    labelKey: "gnarsNfts",
    descriptionKey: "descGnarsNfts",
    coverage: "hasValue",
    countsSkater: (s) => s.gnars_balance > 0,
  },
  {
    value: "gnars",
    group: "holdings",
    labelKey: "gnarsVoters",
    descriptionKey: "descGnarsVotes",
    coverage: "hasValue",
    countsSkater: (s) => s.gnars_votes > 0,
  },
  {
    value: "donations",
    group: "holdings",
    labelKey: "donationsDollar",
    descriptionKey: "descDonations",
    coverage: "hasValue",
    countsSkater: (s) => s.giveth_donations_usd > 0,
  },
  {
    value: "hive",
    group: "holdings",
    labelKey: "hive",
    descriptionKey: "descHive",
    coverage: "hasValue",
    countsSkater: (s) => s.hive_balance > 0,
  },
  {
    value: "eth",
    group: "checks",
    labelKey: "missingEth",
    descriptionKey: "descMissingEth",
    coverage: "pending",
    countsSkater: (s) => !hasEthAddress(s),
  },
  {
    value: "witness",
    group: "checks",
    labelKey: "missingWitness",
    descriptionKey: "descMissingWitness",
    coverage: "pending",
    countsSkater: (s) => !s.has_voted_in_witness,
  },
  {
    value: "last_updated",
    group: "data",
    labelKey: "lastUpdated",
    descriptionKey: "descLastUpdated",
    coverage: "none",
  },
];

/** Dropdown shelves, in display order, with their i18n label keys. */
export const SORT_GROUPS: { group: SortGroup; labelKey: string }[] = [
  { group: "ranking", labelKey: "groupRanking" },
  { group: "holdings", labelKey: "groupHoldings" },
  { group: "checks", labelKey: "groupChecks" },
  { group: "data", labelKey: "groupData" },
];

export const getSortConfig = (value: SortOption): SortOptionConfig =>
  SORT_OPTIONS.find((option) => option.value === value) ?? SORT_OPTIONS[0];

/** The two "who is still missing X" views show ✅/❌ instead of a position. */
export const isCheckSort = (value: SortOption): boolean =>
  getSortConfig(value).group === "checks";

/** How many rows the table shows for any sort. */
export const LEADERBOARD_ROWS = 50;

function compareSkaters(sortBy: SortOption, a: SkaterData, b: SkaterData): number {
  switch (sortBy) {
    case "points":
      return b.points - a.points;
    case "power":
      return b.hp_balance + b.max_voting_power_usd - (a.hp_balance + a.max_voting_power_usd);
    case "posts":
      return b.posts_score - a.posts_score;
    case "nfts":
      return b.skatehive_nft_balance - a.skatehive_nft_balance;
    case "gnars":
      return b.gnars_votes - a.gnars_votes;
    case "donations":
      return b.giveth_donations_usd - a.giveth_donations_usd;
    case "hive":
      return b.hive_balance - a.hive_balance;
    case "eth": {
      // Active skaters without an ETH address first, then by activity.
      const aHasEth = hasEthAddress(a);
      const bHasEth = hasEthAddress(b);
      if (aHasEth === bHasEth) return b.posts_score - a.posts_score;
      return aHasEth ? 1 : -1;
    }
    case "gnars_balance":
      return b.gnars_balance - a.gnars_balance;
    case "witness": {
      // Active skaters who have not voted for the witness first. The API sends
      // null for some donors: compare as booleans, or null vs false makes the
      // comparator inconsistent and the order depends on the input order.
      const aVoted = Boolean(a.has_voted_in_witness);
      const bVoted = Boolean(b.has_voted_in_witness);
      if (aVoted === bVoted) return b.posts_score - a.posts_score;
      return aVoted ? 1 : -1;
    }
    case "last_updated":
      return new Date(b.last_updated).getTime() - new Date(a.last_updated).getTime();
    default:
      return 0;
  }
}

/** The rows the table shows for a sort. */
export function rankSkaters(skaters: SkaterData[], sortBy: SortOption): SkaterData[] {
  const config = getSortConfig(sortBy);
  // A sparse metric should not pad the ranking with skaters who have none of
  // it: only 18 skaters hold a Skatehive NFT, so that view is 18 rows, not 50
  // with 32 zeros. The checklists are exempt - they rank by what is missing.
  const eligible =
    config.coverage === "hasValue" && config.countsSkater
      ? skaters.filter(config.countsSkater)
      : skaters;
  return [...eligible]
    .sort((a, b) => compareSkaters(config.value, a, b))
    .slice(0, LEADERBOARD_ROWS);
}

export interface LeaderboardStats {
  total: number;
  /** Skaters with points above zero. */
  scored: number;
  /** How many skaters each counting sort covers. */
  coverage: Partial<Record<SortOption, number>>;
}

/**
 * Everything the page needs from the full list (1,860 skaters): the rows any
 * sort can show (about 270) and the counts. Rows keep the input order, so
 * ties rank exactly as they would in the full list (the sort is stable).
 */
export function summarizeLeaderboard(skaters: SkaterData[]): {
  rows: SkaterData[];
  stats: LeaderboardStats;
} {
  const shown = new Set<SkaterData>();
  const coverage: LeaderboardStats["coverage"] = {};
  for (const option of SORT_OPTIONS) {
    for (const skater of rankSkaters(skaters, option.value)) shown.add(skater);
    if (option.countsSkater) coverage[option.value] = skaters.filter(option.countsSkater).length;
  }
  return {
    rows: skaters.filter((skater) => shown.has(skater)),
    stats: {
      total: skaters.length,
      scored: skaters.filter((skater) => skater.points > 0).length,
      coverage,
    },
  };
}
