"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Box,
  Button,
  Checkbox,
  Heading,
  Menu,
  MenuButton,
  MenuList,
  MenuItemOption,
  MenuOptionGroup,
  Stack,
  Text,
} from "@chakra-ui/react";
import { ChevronDownIcon } from "@chakra-ui/icons";
import { useAioha } from "@aioha/react-ui";
import { useTranslations } from "@/lib/i18n/hooks";
import HiveClient from "@/lib/hive/hiveclient";
import { hasPrivateContent } from "@/lib/hive/privatePostPreview";
import { refreshPreview } from "@/public/private-magposts/refresh.mjs";
import SharingPassword from "@/components/compose/SharingPassword";
import {
  listFollowers,
  listMigrationPosts,
  loadMigrationPost,
  migrateOne,
  recipientKeys,
  type Audience,
  type MigrationRow,
} from "@/public/private-magposts/migration.mjs";

const rpc = (method: string, params: unknown) => {
  const [api, name] = method.split(".");
  return HiveClient.call(api, name, params);
};

function Migration() {
  const params = useSearchParams();
  const { user } = useAioha();
  const t = useTranslations("postPrivacy");
  const target = params?.get("author") || user;
  const permlink = params?.get("permlink") || "";
  const queryMode = params?.get("mode");
  const snapsOnly = params?.get("kind") === "snaps";
  const initial =
    queryMode === "followers" || queryMode === "password" ? queryMode : "memo";
  if (!user || user !== target)
    return (
      <Text p={5}>
        {t("connect")} {target && "@" + target}
      </Text>
    );
  return (
    <Manager
      key={JSON.stringify([user, permlink, queryMode, snapsOnly])}
      pendingOnly={queryMode === "pending"}
      snapsOnly={snapsOnly}
      author={user}
      permlink={permlink}
      initial={initial}
    />
  );
}

function Manager({
  author,
  permlink,
  initial,
  pendingOnly,
  snapsOnly,
}: {
  author: string;
  permlink: string;
  initial: Audience;
  pendingOnly: boolean;
  snapsOnly: boolean;
}) {
  const t = useTranslations("postPrivacy");
  const pendingLabel = useTranslations("privateReader")("encryptPending");
  const { aioha } = useAioha();
  const [mode, setMode] = useState(initial);
  const [rows, setRows] = useState<MigrationRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [followers, setFollowers] = useState<string[]>([]);
  const [approved, setApproved] = useState<Set<string>>(new Set());
  const [password, setPassword] = useState("");
  const [stalePreviews, setStalePreviews] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const [retry, setRetry] = useState(0);
  const running = useRef(false);
  const alive = useRef(false);
  const stop = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop.current = true;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    async function load() {
      if (permlink) {
        const p = await loadMigrationPost(author, permlink, rpc);
        return [
          {
            permlink: p.permlink,
            title: p.title,
            locked: hasPrivateContent(p),
          },
        ];
      }
      return listMigrationPosts(author, rpc, (n) => {
        if (active) setProgress(String(n));
      }, snapsOnly);
    }
    load()
      .then((items) => {
        if (active) {
          const visible = pendingOnly ? items.filter(row => !row.locked) : items;
          setRows(visible);
          setSelected(new Set(permlink || pendingOnly ? visible.map(row => row.permlink) : []));
          setProgress("");
        }
      })
      .catch((e) => {
        if (active) setError(String(e.message || e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [author, permlink, pendingOnly, snapsOnly, retry]);
  useEffect(() => {
    let active = true;
    if (mode === "followers")
      listFollowers(author, rpc)
        .then((names) => {
          if (active) setFollowers(names);
        })
        .catch((e) => {
          if (active) setError(String(e.message || e));
        });
    return () => {
      active = false;
    };
  }, [author, mode, retry]);

  async function refresh(link: string) {
    const ok = await refreshPreview("/api/private-posts/refresh", author, link);
    if (alive.current) setStalePreviews(prev => ok ? prev.filter(p => p !== link) : [...new Set([...prev, link])]);
  }

  async function apply() {
    if (running.current || !review) return;
    running.current = true;
    stop.current = false;
    setBusy(true);
    setError("");
    const assertActive = () => {
      if (!alive.current || stop.current || aioha.getCurrentUser() !== author)
        throw new Error(t("stopped"));
    };
    try {
      const dhive = await import("@hiveio/dhive");
      const keys = await recipientKeys(
        author,
        mode === "followers" ? [...approved] : [],
        rpc,
      );
      let block = 0;
      for (const link of selected) {
        assertActive();
        setProgress(link);
        block = await migrateOne({
          author,
          permlink: link,
          mode,
          password,
          keys,
          rpc,
          dhive,
          previousBlock: block,
          pendingOnly,
          assertActive,
        });
        await refresh(link);
        if (alive.current) {
          setSelected((prev) => {
            const next = new Set(prev);
            next.delete(link);
            return next;
          });
          setRows((prev) =>
            pendingOnly ? prev.filter(row => row.permlink !== link) : prev.map((row) =>
              row.permlink === link ? { ...row, locked: true, title: "" } : row,
            ),
          );
        }
      }
      if (alive.current) {
        setProgress(t("complete"));
        setPassword("");
      }
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      running.current = false;
      if (alive.current) {
        setBusy(false);
        setReview(false);
      }
    }
  }
  function toggle(prev: Set<string>, value: string) {
    const next = new Set(prev);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  }
  const valid =
    selected.size > 0 &&
    (mode !== "password" || password.trim().length >= 16) &&
    (mode !== "followers" || approved.size > 0);
  return (
    <Stack as="main" maxW="780px" mx="auto" p={5} spacing={4}>
      <Heading size="lg">{pendingOnly ? pendingLabel : t("heading")}</Heading>
      <Text>@{author}</Text>
      <Text>{t("history")}</Text>
      <Box>
        <Text id="audience-label" fontFamily="mono" fontSize="sm" mb={1}>
          {t("audience")}
        </Text>
        <Menu matchWidth placement="bottom-start">
          <MenuButton
            as={Button}
            w="full"
            variant="outline"
            textAlign="start"
            fontFamily="mono"
            color="primary"
            borderColor="primary"
            bg="background"
            rightIcon={<ChevronDownIcon />}
            _hover={{ bg: "subtle" }}
            _active={{ bg: "subtle" }}
            aria-labelledby="audience-label audience-value"
            isDisabled={busy || review}
          >
            <span id="audience-value">{t(mode)}</span>
          </MenuButton>
          <MenuList minW={0} bg="background" borderColor="primary" py={1}>
            <MenuOptionGroup type="radio" value={mode} onChange={value => {
              if (value !== mode && (value === "memo" || value === "password" || value === "followers")) {
                setMode(value);
                setPassword("");
              }
            }}>
              {(["memo", "password", "followers"] as const).map(value => (
                <MenuItemOption key={value} value={value} fontFamily="mono"
                  color={mode === value ? "primary" : "text"} bg="background"
                  _hover={{ bg: "subtle" }} _focus={{ bg: "subtle" }}>
                  {t(value)}
                </MenuItemOption>
              ))}
            </MenuOptionGroup>
          </MenuList>
        </Menu>
      </Box>
      {mode === "password" && (
        <SharingPassword
          value={password}
          onChange={setPassword}
          disabled={busy || review}
        />
      )}
      {mode === "followers" && (
        <Box>
          <Text>{t("snapshot")}</Text>
          <Checkbox
            isDisabled={busy || review || !followers.length}
            isChecked={!!followers.length && approved.size === followers.length}
            onChange={(e) =>
              setApproved(new Set(e.target.checked ? followers : []))
            }
          >
            {t("allFollowers")} ({followers.length})
          </Checkbox>
          <Stack maxH="220px" overflowY="auto">
            {followers.map((name) => (
              <Checkbox
                key={name}
                isDisabled={busy || review}
                isChecked={approved.has(name)}
                onChange={() => setApproved((prev) => toggle(prev, name))}
              >
                @{name}
              </Checkbox>
            ))}
          </Stack>
        </Box>
      )}
      {!loading && (
        <Box>
          <Checkbox
            isDisabled={busy || review || !rows.length}
            isChecked={!!rows.length && selected.size === rows.length}
            onChange={(e) =>
              setSelected(
                new Set(e.target.checked ? rows.map((r) => r.permlink) : []),
              )
            }
          >
            {t("allPosts")} ({rows.length})
          </Checkbox>
          <Stack maxH="320px" overflowY="auto">
            {rows.map((r) => (
              <Checkbox
                key={r.permlink}
                isDisabled={busy || review}
                isChecked={selected.has(r.permlink)}
                onChange={() => setSelected((prev) => toggle(prev, r.permlink))}
              >
                {r.locked ? "🔒 " : ""}
                {r.title || r.permlink} · {r.permlink}
              </Checkbox>
            ))}
          </Stack>
        </Box>
      )}
      <Text role="status">
        {loading ? t("loading") + " " : ""}
        {progress}
      </Text>
      {stalePreviews.length > 0 && <Box>
        <Text role="status">{t("previewPending")} ({stalePreviews.length})</Text>
        <Button isLoading={refreshing} isDisabled={busy} onClick={async () => {
          setRefreshing(true);
          try { for (const link of stalePreviews) await refresh(link); }
          finally { if (alive.current) setRefreshing(false); }
        }}>{t("refreshPreviews")}</Button>
      </Box>}
      {error && <Text role="alert">{error}</Text>}
      {error && !busy && (
        <Button
          onClick={() => {
            setReview(false);
            setRetry((n) => n + 1);
          }}
        >
          {t("reload")}
        </Button>
      )}
      {review && (
        <Text>
          {t("review")}: {selected.size} · {t(mode)}
          {mode === "followers" && " (" + approved.size + ")"}
        </Text>
      )}
      {review ? (
        <Button isLoading={busy} onClick={apply}>
          {t("confirm")}
        </Button>
      ) : (
        <Button isDisabled={!valid || loading} onClick={() => setReview(true)}>
          {t("review")} ({selected.size})
        </Button>
      )}
      {review && (
        <Button
          onClick={() => {
            if (busy) stop.current = true;
            else setReview(false);
          }}
        >
          {t("stop")}
        </Button>
      )}
    </Stack>
  );
}

export default function PostPrivacyPage() {
  return (
    <Suspense>
      <Migration />
    </Suspense>
  );
}
