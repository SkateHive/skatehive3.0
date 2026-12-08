"use client";
import { useState, useEffect, useCallback, useMemo } from "react";
import dynamic from "next/dynamic";
import { useFarcasterSession } from "../../hooks/useFarcasterSession";
import useHiveAccount from "@/hooks/useHiveAccount";
import useMarketPrices from "@/hooks/useMarketPrices";
import { useBtcBalance } from "@/hooks/useBtcBalance";
import { useRegisteredBtcAddress } from "@/hooks/useRegisteredBtcAddress";
import { migrateLegacyMetadata } from "@/lib/utils/metadataMigration";
import { useBankActions } from "@/hooks/wallet";
import { useAccount } from "wagmi";
import { useTranslations } from "@/contexts/LocaleContext";
import {
  Box,
  Grid,
  Text,
  Spinner,
  useDisclosure,
  VStack,
  HStack,
  Button,
  Image,
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  useToast,
} from "@chakra-ui/react";
import { useAioha } from "@aioha/react-ui";
import HiveLoginModal from "@/components/layout/HiveLoginModal";
import { convertVestToHive } from "@/lib/hive/client-functions";
import { extractNumber } from "@/lib/utils/extractNumber";
import { localCacheGet, localCacheSet } from "@/lib/utils/localCache";
import { Asset } from "@hiveio/dhive";
import HivePowerSection from "./HivePowerSection";
import SkateBankSection from "./SkateBankSection";
import SavingsJarsSection from "./SavingsJarsSection";
import NFTSection from "./NFTSection";
import { useHbdSavingsRate } from "@/hooks/wallet/useHbdSavingsRate";
import { estimateSavingsInterest, type SavingsAccountFields } from "@/lib/hive/savingsInterest";

import { PortfolioProvider } from "@/contexts/PortfolioContext";
import { useLinkedIdentities } from "@/contexts/LinkedIdentityContext";
import TotalPortfolioValue from "./components/TotalPortfolioValue";
import PIXTabContent from "./components/PIXTabContent";
import HiveTransactionHistory from "./components/HiveTransactionHistory";
import ClaimRewards from "./components/ClaimRewards";
import DefiPositionsSection from "@/components/wallet/components/DefiPositionsSection";
import UnpricedBalancesNotice from "@/components/wallet/components/UnpricedBalancesNotice";
import UnifiedWalletTable from "./UnifiedWalletTable";
import UnifiedSwapSection from "./UnifiedSwapSection";
import WalletErrorBoundary from "./WalletErrorBoundary";

// recharts lives only in these two, and neither is on the initial tab.
const EarnSection = dynamic(() => import("./EarnSection"));
const SavingsYieldChart = dynamic(() =>
  import("./YieldChart").then((m) => m.SavingsYieldChart)
);

// HP per VEST barely moves in a day, so a cached ratio shows Hive Power with
// the saved account while get_dynamic_global_properties is still in flight.
const HP_PER_VEST_KEY = "hive_hp_per_vest";
const HP_PER_VEST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

type ChainFilter = "all" | "hive" | "evm" | "farcaster";

interface MainWalletProps {
  username?: string;
}

export default function MainWallet({ username }: MainWalletProps) {
  const { user: aiohaUser } = useAioha();
  const { identities: linkedIdentities, hiveIdentity } = useLinkedIdentities();
  // Effective Hive user: prefer the Keychain/Aioha session, else the Hive
  // identity linked to the userbase (email / sponsored) account. This makes the
  // Hive wallet VISIBLE without Hive Keychain. Money-moving actions (send,
  // power up, savings, swaps) still sign through the child modals' own Aioha, so
  // they prompt to connect Keychain when there's no active key — Keychain stays
  // an extra tool, only needed to move funds.
  const user = aiohaUser || hiveIdentity?.handle || null;
  const { hiveAccount, isLoading } = useHiveAccount(user || "");
  const { claimInterest } = useBankActions();
  const { isConnected, address } = useAccount();
  const { isAuthenticated: isFarcasterConnected, profile: farcasterProfile } =
    useFarcasterSession();

  const [isMounted, setIsMounted] = useState(false);
  const [chainFilter, setChainFilter] = useState<ChainFilter>("all");
  const [hivePower, setHivePower] = useState<string | undefined>(undefined);

  const { hivePrice, hbdPrice, btcPrice } = useMarketPrices();

  // Self-claimed BTC address — prefer on-chain Hive metadata, fall back to the
  // userbase DB so any save path is honored by the swap / Claim-to-BTC flows.
  const metaBtc = useMemo(() => {
    const raw = hiveAccount?.json_metadata;
    if (!raw) return "";
    try {
      const migrated = migrateLegacyMetadata(JSON.parse(raw));
      return migrated.extensions?.wallets?.btc_address || "";
    } catch {
      return "";
    }
  }, [hiveAccount?.json_metadata]);
  const btcAddress = useRegisteredBtcAddress(user, metaBtc);

  const { balanceBtc } = useBtcBalance(btcAddress);
  const toast = useToast();
  const t = useTranslations();

  const {
    isOpen: isHiveModalOpen,
    onOpen: openHiveModal,
    onClose: closeHiveModal,
  } = useDisclosure();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  function assetToString(val: string | Asset): string {
    return typeof val === "string" ? val : val.toString();
  }

  useEffect(() => {
    if (!hiveAccount?.vesting_shares) return;
    const vests = Number(extractNumber(String(hiveAccount.vesting_shares)));
    const cachedRatio = localCacheGet<number>(HP_PER_VEST_KEY, HP_PER_VEST_MAX_AGE_MS);
    if (cachedRatio) setHivePower((vests * cachedRatio).toFixed(3));
    convertVestToHive(vests)
      .then((power) => {
        setHivePower(power.toFixed(3));
        if (vests > 0) localCacheSet(HP_PER_VEST_KEY, power / vests);
      })
      .catch((err) => console.error("Failed to convert vesting shares", err));
  }, [hiveAccount?.vesting_shares]);

  const handleConnectHive = useCallback(() => {
    if (!user) openHiveModal();
  }, [user, openHiveModal]);

  const handleClaimHbdInterest = useCallback(async () => {
    const result = await claimInterest();
    toast({
      title: result.success ? t("status.success") : t("common.error"),
      description: result.success
        ? t("notifications.success.transactionComplete")
        : result.error || t("notifications.error.failedToSend"),
      status: result.success ? "success" : "error",
      duration: 5000,
      isClosable: true,
    });
  }, [claimInterest, toast, t]);

  const hiveBalances = useMemo(() => {
    const balance =
      user && hiveAccount?.balance
        ? String(extractNumber(assetToString(hiveAccount.balance)))
        : "N/A";
    const hbdBalance =
      user && hiveAccount?.hbd_balance
        ? String(extractNumber(assetToString(hiveAccount.hbd_balance)))
        : "N/A";
    const hbdSavingsBalance =
      user && hiveAccount?.savings_hbd_balance
        ? String(extractNumber(assetToString(hiveAccount.savings_hbd_balance)))
        : "N/A";
    return { balance, hbdBalance, hbdSavingsBalance };
  }, [
    user,
    hiveAccount?.balance,
    hiveAccount?.hbd_balance,
    hiveAccount?.savings_hbd_balance,
  ]);

  const hbdRate = useHbdSavingsRate();

  const hbdInterestData = useMemo(() => {
    if (!user || !hiveAccount?.savings_hbd_balance) {
      return {
        savingsHbdBalance: 0,
        estimatedClaimableInterest: 0,
        daysUntilClaim: 0,
        lastInterestPayment: undefined,
      };
    }
    const est = estimateSavingsInterest(hiveAccount as SavingsAccountFields, hbdRate);
    return {
      savingsHbdBalance: est.balance,
      estimatedClaimableInterest: est.accrued,
      daysUntilClaim: est.daysUntilClaim,
      // undefined when the chain says "never paid" (1970-01-01)
      lastInterestPayment: est.lastPayment != null ? hiveAccount.savings_hbd_last_interest_payment : undefined,
    };
  }, [user, hiveAccount, hbdRate]);

  const totalHiveAssetsValue = useMemo(() => {
    if (!user || !hivePrice || !hbdPrice) return 0;
    const hive = parseFloat(
      hiveBalances.balance === "N/A" ? "0" : hiveBalances.balance,
    );
    const hp = parseFloat(hivePower || "0");
    const hbd = parseFloat(
      hiveBalances.hbdBalance === "N/A" ? "0" : hiveBalances.hbdBalance,
    );
    const hbdSav = parseFloat(
      hiveBalances.hbdSavingsBalance === "N/A"
        ? "0"
        : hiveBalances.hbdSavingsBalance,
    );
    return (hive + hp) * hivePrice + (hbd + hbdSav) * hbdPrice;
  }, [user, hivePrice, hbdPrice, hiveBalances, hivePower]);

  const btcValue = useMemo(() => {
    if (!balanceBtc || !btcPrice) return 0;
    return balanceBtc * btcPrice;
  }, [balanceBtc, btcPrice]);

  const hasLinkedFarcaster = linkedIdentities.some((i) => i.type === "farcaster");
  const hasEVM = isMounted && (isConnected || isFarcasterConnected || hasLinkedFarcaster);
  const hasFarcaster = isMounted && (isFarcasterConnected || hasLinkedFarcaster);

  // Wait for Hive only when nothing is saved for this user; a cached account
  // renders at once and useHiveAccount refreshes it in the background.
  const hasAccountForUser = !!user && hiveAccount?.name === user;
  if ((isLoading && user && !hasAccountForUser) || !isMounted) {
    return (
      <Box
        display="flex"
        justifyContent="center"
        alignItems="center"
        height="100vh"
      >
        <Spinner size="xl" color="primary" />
      </Box>
    );
  }

  const chainFilterButtons: {
    key: ChainFilter;
    label: string;
    logo?: string;
    show: boolean;
  }[] = [
    { key: "all", label: "All Chains", show: true },
    { key: "hive", label: "Hive", logo: "/logos/hiveLogo.png", show: !!user },
    {
      key: "evm",
      label: "EVM",
      logo: "/logos/ethereum_logo.png",
      show: hasEVM,
    },
    {
      key: "farcaster",
      label: "Farcaster",
      logo: "/logos/farcaster.svg",
      show: hasFarcaster,
    },
  ];

  const showHiveExtras =
    (chainFilter === "all" || chainFilter === "hive") && !!user;

  return (
    <>
      <WalletErrorBoundary>
      <PortfolioProvider
        address={isConnected ? address : undefined}
        farcasterAddress={
          // Active Farcaster session takes priority; fall back to DB-linked custody address
          (isFarcasterConnected && farcasterProfile?.custody) ||
          linkedIdentities.find((i) => i.type === "farcaster")?.address ||
          undefined
        }
        farcasterVerifiedAddresses={(() => {
          // Gather all EVM-type addresses from DB identities
          const dbEvmAddresses = linkedIdentities
            .filter((i) => i.type === "evm" && i.address)
            .map((i) => i.address as string);
          // Also gather verifications stored in farcaster identity metadata
          const fcMeta = linkedIdentities.find((i) => i.type === "farcaster")?.metadata;
          const fcVerifications: string[] = Array.isArray(fcMeta?.verifications)
            ? (fcMeta.verifications as unknown[]).filter(
                (v): v is string => typeof v === "string" && v.startsWith("0x")
              )
            : [];
          // Merge: active session verifications + DB EVM + FC metadata verifications
          const sessionVerifications: string[] =
            (isFarcasterConnected && farcasterProfile?.verifications) || [];
          const allLinked = [...sessionVerifications, ...dbEvmAddresses, ...fcVerifications];
          // Deduplicate, exclude active wagmi address (already covered by `address` prop)
          const seen = new Set<string>();
          const activeAddr = address?.toLowerCase();
          return allLinked.filter((a) => {
            const norm = a.toLowerCase();
            if (norm === activeAddr) return false;
            if (seen.has(norm)) return false;
            seen.add(norm);
            return true;
          });
        })()}
      >
        <Box
          w="100%"
          maxW="100vw"
          overflowX="hidden"
          sx={{ scrollbarWidth: "none" }}
        >
          <Grid
            templateColumns={{ base: "1fr", md: "2fr 1fr" }}
            gap={{ base: 4, md: 6 }}
            alignItems="stretch"
            m={{ base: 0, md: 4 }}
            height={{ md: "100%" }}
          >
            {/* ── LEFT: Main Wallet Panel ── */}
            <Box
              bg="muted"
              display="flex"
              flexDirection="column"
              height="100%"
              minW={0}
            >
              <Tabs variant="unstyled" size="md" flex={1} isLazy lazyBehavior="keepMounted">
                <TabList
                  mb={4}
                  bg="background"
                  border="1px solid"
                  borderColor="border"
                  borderRadius="none"
                  p={0}
                  gap={0}
                >
                  {(
                    [
                      { key: "overview", show: true },
                      { key: "art", show: isConnected },
                      { key: "earn", show: isConnected },
                      { key: "skatebank", show: !!user },
                      { key: "pix", show: !!user },
                    ] as const
                  )
                    .filter((tab) => tab.show)
                    .map((tab, i, arr) => (
                      <Tab
                        key={tab.key}
                        flex={1}
                        borderRadius="none"
                        borderRight={i < arr.length - 1 ? "1px solid" : "none"}
                        borderColor="border"
                        fontWeight="bold"
                        fontSize={{ base: "xs", md: "sm" }}
                        py={3}
                        letterSpacing="wide"
                        _selected={{
                          bg: "primary",
                          color: "background",
                          borderColor: "primary",
                        }}
                        _hover={{ opacity: 0.8 }}
                      >
                        {t(`wallet.tabs.${tab.key}`)}
                      </Tab>
                    ))}
                </TabList>

                <TabPanels flex={1}>
                  {/* ── WALLET OVERVIEW ── */}
                  <TabPanel p={0}>
                    {/* Total value */}
                    <TotalPortfolioValue
                      totalHiveAssetsValue={totalHiveAssetsValue}
                      chainFilter={chainFilter}
                      btcValue={btcValue}
                    />

                    {/* Saved balance shown while get_accounts refreshes it */}
                    {isLoading && hasAccountForUser && (
                      <HStack justify="center" mb={2} color="dim" fontSize="xs">
                        <Spinner size="xs" />
                        <Text>{t("wallet.updating")}</Text>
                      </HStack>
                    )}

                    {/* Chain filter pills */}
                    <HStack spacing={2} mb={4} flexWrap="wrap" justify="center">
                      {chainFilterButtons
                        .filter((b) => b.show)
                        .map((btn) => (
                          <Button
                            key={btn.key}
                            size="sm"
                            variant={
                              chainFilter === btn.key ? "solid" : "outline"
                            }
                            colorScheme={
                              chainFilter === btn.key ? "orange" : "gray"
                            }
                            onClick={() => setChainFilter(btn.key)}
                            fontWeight={
                              chainFilter === btn.key ? "bold" : "normal"
                            }
                            borderRadius="none"
                            letterSpacing="wide"
                            leftIcon={
                              btn.logo ? (
                                <Image
                                  src={btn.logo}
                                  w="14px"
                                  h="14px"
                                  borderRadius="none"
                                  alt={btn.label}
                                />
                              ) : undefined
                            }
                          >
                            {btn.label}
                          </Button>
                        ))}
                    </HStack>

                    {/* Unified token table */}
                    <UnifiedWalletTable
                      chainFilter={chainFilter}
                      hiveBalance={hiveBalances.balance}
                      hbdBalance={hiveBalances.hbdBalance}
                      hivePower={hivePower || "0"}
                      hbdSavingsBalance={hiveBalances.hbdSavingsBalance}
                      hivePrice={hivePrice}
                      hbdPrice={hbdPrice}
                      hiveUser={user}
                      btcAddress={btcAddress}
                      btcBalance={balanceBtc}
                      btcPrice={btcPrice}
                    />

                    {/* Read on-chain but unpriceable — shown as a failure, never as $0 */}
                    <UnpricedBalancesNotice chainFilter={chainFilter} />

                    {/* In DeFi: protocol positions (separate from wallet tokens) */}
                    <DefiPositionsSection chainFilter={chainFilter} />

                    {/* Hive activity history */}
                    {showHiveExtras && (
                      <Box mt={4}>
                        <HiveTransactionHistory searchAccount={user} />
                      </Box>
                    )}
                  </TabPanel>

                  {/* ── ART ── */}
                  {isConnected && (
                    <TabPanel p={0}>
                      <NFTSection />
                    </TabPanel>
                  )}

                  {/* ── EARN ── */}
                  {isConnected && (
                    <TabPanel p={0}>
                      <EarnSection owner={user ? `@${user}` : undefined} />
                    </TabPanel>
                  )}

                  {/* ── SKATEBANK ── */}
                  {user && (
                    <TabPanel p={0}>
                      <VStack spacing={4} align="stretch">
                        <HivePowerSection
                          hivePower={hivePower}
                          hivePrice={hivePrice}
                          hiveBalance={hiveBalances.balance}
                        />
                        <SkateBankSection
                          hbdBalance={hiveBalances.hbdBalance}
                          hbdSavingsBalance={hiveBalances.hbdSavingsBalance}
                          hbdPrice={hbdPrice}
                          estimatedClaimableInterest={
                            hbdInterestData.estimatedClaimableInterest
                          }
                          daysUntilClaim={hbdInterestData.daysUntilClaim}
                          lastInterestPayment={
                            hbdInterestData.lastInterestPayment
                          }
                          savings_withdraw_requests={
                            hiveAccount?.savings_withdraw_requests || 0
                          }
                          onClaimInterest={handleClaimHbdInterest}
                        />
                        <SavingsYieldChart
                          username={user}
                          savingsBalance={hbdInterestData.savingsHbdBalance}
                          accruedInterest={hbdInterestData.estimatedClaimableInterest}
                          apr={hbdRate}
                        />
                        <SavingsJarsSection
                          hbdBalance={hiveBalances.hbdBalance}
                          hbdPrice={hbdPrice}
                        />
                      </VStack>
                    </TabPanel>
                  )}

                  {/* ── PIX ── */}
                  {user && (
                    <TabPanel p={0}>
                      <VStack spacing={4} align="stretch">
                        <PIXTabContent />
                      </VStack>
                    </TabPanel>
                  )}

                </TabPanels>
              </Tabs>
            </Box>

            {/* ── RIGHT: Swap (desktop only) ── */}
            <VStack
              display={{ base: "none", md: "flex" }}
              spacing={4}
              align="stretch"
              maxW={{ base: "100%", md: "340px" }}
              mx={{ base: 0, md: "auto" }}
              height="100%"
              justifyContent="flex-start"
              minW={0}
            >
              <UnifiedSwapSection />
              {user && (
                <ClaimRewards
                  reward_hbd_balance={hiveAccount?.reward_hbd_balance}
                  reward_hive_balance={hiveAccount?.reward_hive_balance}
                  reward_vesting_balance={hiveAccount?.reward_vesting_balance}
                  reward_vesting_hive={hiveAccount?.reward_vesting_hive}
                  hivePower={hivePower}
                  btcAddress={btcAddress}
                  hiveBalance={String(hiveAccount?.balance || "0.000 HIVE")}
                />
              )}
            </VStack>
          </Grid>

          <HiveLoginModal isOpen={isHiveModalOpen} onClose={closeHiveModal} />
        </Box>
      </PortfolioProvider>
      </WalletErrorBoundary>
    </>
  );
}
