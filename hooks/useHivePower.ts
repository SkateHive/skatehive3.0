import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import HiveClient from "@/lib/hive/hiveclient";
import { ExtendedAccount } from "@hiveio/dhive";

async function fetchAccountAndHP(
  username: string
): Promise<{ account: ExtendedAccount; hivePower: number }> {
  const accounts = await HiveClient.database.getAccounts([username]);
  if (!accounts || !accounts[0]) {
    throw new Error("Account not found");
  }
  const acc = accounts[0];

  const globalProps = await HiveClient.call(
    "condenser_api",
    "get_dynamic_global_properties",
    []
  );
  const totalVestingFund = parseFloat(String(globalProps.total_vesting_fund_hive).split(" ")[0]);
  const totalVestingShares = parseFloat(String(globalProps.total_vesting_shares).split(" ")[0]);
  // Calculate user's HP
  const vestingShares = parseFloat(String(acc.vesting_shares).split(" ")[0]);
  const receivedVestingShares = parseFloat(String(acc.received_vesting_shares).split(" ")[0]);
  const delegatedVestingShares = parseFloat(String(acc.delegated_vesting_shares).split(" ")[0]);
  const userVests = vestingShares + receivedVestingShares - delegatedVestingShares;
  return { account: acc, hivePower: (totalVestingFund * userVests) / totalVestingShares };
}

/**
 * useHivePower - React hook to fetch a user's Hive Power (HP) and estimate vote value
 * @param username Hive username
 * @returns { hivePower, isLoading, error, estimateVoteValue }
 */
export default function useHivePower(username: string) {
  const normalizedUsername = useMemo(
    () => (username?.trim().toLowerCase() ?? ""),
    [username]
  );
  // Every Snap, PostCard and composer on a page calls this hook for the same
  // user; one query per username lets them share a single pair of RPC calls.
  const query = useQuery({
    queryKey: ["hive-power", normalizedUsername],
    queryFn: () => fetchAccountAndHP(normalizedUsername),
    enabled: !!normalizedUsername,
    retry: false, // as before: HiveClient already fails over between nodes
  });
  const account = query.data?.account ?? null;
  const hivePower = query.data?.hivePower ?? null;
  const isLoading = query.isLoading;
  const error = query.error
    ? (query.error as Error).message || "Error fetching Hive Power"
    : null;

  /**
   * Estimate the value of a vote for this user at a given voting power percentage (0-100)
   * @param votingPowerPercent number (0-100)
   * @returns estimated value in HBD
   */
  const estimateVoteValue = useCallback(
    async (votingPowerPercent: number) => {

      // If no account data is available, fetch it directly
      let accountData = account;
      if (!accountData && username) {
        try {
          const accounts = await HiveClient.database.getAccounts([username]);
          if (accounts && accounts[0]) {
            accountData = accounts[0];
          } else {
            return 0;
          }
        } catch (error) {
          console.error("❌ useHivePower: Error fetching account data directly:", error);
          return 0;
        }
      }

      if (!accountData) {
        return 0;
      }
      
      try {
        // Fetch reward fund and feed history for accurate calculation
        const [rewardFund, feedHistory] = await Promise.all([
          HiveClient.database.call("get_reward_fund", ["post"]),
          HiveClient.database.call("get_feed_history", []),
        ]);
        
        const { reward_balance, recent_claims } = rewardFund;
        const { base, quote } = feedHistory.current_median_history;
        const baseNumeric = parseFloat(String(base).split(" ")[0]);
        const quoteNumeric = parseFloat(String(quote).split(" ")[0]);
        const hbdMedianPrice = baseNumeric / quoteNumeric;
        const rewardBalanceNumeric = parseFloat(String(reward_balance).split(" ")[0]);
        const recentClaimsNumeric = parseFloat(String(recent_claims));
        const vestingSharesNumeric = parseFloat(String(accountData.vesting_shares).split(" ")[0]);
        const receivedVestingSharesNumeric = parseFloat(String(accountData.received_vesting_shares).split(" ")[0]);
        const delegatedVestingSharesNumeric = parseFloat(String(accountData.delegated_vesting_shares).split(" ")[0]);
        const total_vests = vestingSharesNumeric + receivedVestingSharesNumeric - delegatedVestingSharesNumeric;
        const final_vest = total_vests * 1e6;
        // Voting power is from 0-100, but blockchain expects 0-10000
        const voting_power = accountData.voting_power || 0;
        // Use the provided votingPowerPercent (slider value)
        const used_power = Math.floor((voting_power * votingPowerPercent) / 100);
        const rshares = (used_power * final_vest) / 10000 / 50;
        const estimate = (rshares / recentClaimsNumeric) * rewardBalanceNumeric * hbdMedianPrice;
        
        
        
        return estimate;
      } catch (error) {
        console.error("❌ useHivePower: Error in vote value estimation:", error);
        return 0;
      }
    },
    [account, normalizedUsername]
  );

  return { hivePower, isLoading, error, estimateVoteValue };
} 
