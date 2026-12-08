"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Discussion } from "@hiveio/dhive";
import useEffectiveHiveUser from "@/hooks/useEffectiveHiveUser";
import HiveClient from "@/lib/hive/hiveclient";
import { getPost } from "@/lib/hive/client-functions";
import { hasPrivateContent } from "@/lib/hive/privatePostPreview";
import { inScope } from "@/public/private-magposts/scope.mjs";
import { openPost } from "@/lib/hive/privatePost";

type Plain = Awaited<ReturnType<typeof openPost>>;
type Entry = { body: string; plain: Plain };
type Session = {
  owner: string | null;
  count: number;
  busy: boolean;
  done: boolean;
  error: string;
  read: (
    post: Pick<Discussion, "author" | "permlink" | "body">,
  ) => Plain | undefined;
  unlock: () => Promise<void>;
  lock: () => void;
  lockPost: (permlink: string) => void;
};
const Context = createContext<Session | null>(null);
export const usePrivateProfile = () => useContext(Context);

export function PrivateProfileProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { handle } = useEffectiveHiveUser();
  return (
    <SessionState key={handle || ""} owner={handle}>
      {children}
    </SessionState>
  );
}

function SessionState({
  owner,
  children,
}: {
  owner: string | null;
  children: React.ReactNode;
}) {
  const entries = useRef(new Map<string, Entry>());
  const generation = useRef(0);
  const running = useRef(false);
  const individuallyLocked = useRef(new Set<string>());
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  function clear() {
    generation.current++;
    entries.current.clear();
    running.current = false;
  }
  useEffect(() => clear, []);
  function lock() {
    clear();
    setCount(0);
    setBusy(false);
    setDone(false);
    setError("");
  }
  function lockPost(permlink: string) {
    if (entries.current.delete(permlink)) {
      individuallyLocked.current.add(permlink);
      setCount(entries.current.size);
      setDone(false);
    }
  }
  async function unlock() {
    if (!owner || running.current) return;
    individuallyLocked.current.clear();
    const run = ++generation.current;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      for (const sort of ["posts", "comments"]) {
        const seen = new Set<string>();
        let cursor = "";
        while (run === generation.current) {
          const page: Discussion[] = await HiveClient.call(
            "bridge",
            "get_account_posts",
            {
              account: owner,
              sort,
              limit: 20,
              ...(cursor && { start_author: owner, start_permlink: cursor }),
            },
          );
          if (!Array.isArray(page)) throw new Error("Invalid Hive response");
          for (const row of page) {
            if (run !== generation.current) return;
            if (row.author !== owner || !hasPrivateContent(row)) continue;
            if (!inScope(row, sort === "comments" ? "snaps" : "posts")) continue;
            if (individuallyLocked.current.has(row.permlink)) continue;
            if (entries.current.get(row.permlink)?.body === row.body) continue;
            const post = await getPost(owner, row.permlink);
            if (run !== generation.current) return;
            if (
              post.author !== owner ||
              post.permlink !== row.permlink ||
              !hasPrivateContent(post)
            )
              continue;
            if (entries.current.get(post.permlink)?.body === post.body)
              continue;
            const plain = await openPost(owner, post.body, post.json_metadata);
            if (run !== generation.current) return;
            entries.current.set(post.permlink, { body: post.body, plain });
            setCount(entries.current.size);
          }
          if (page.length < 20) break;
          cursor = page[page.length - 1].permlink;
          if (!cursor || seen.has(cursor))
            throw new Error("Hive pagination stalled");
          seen.add(cursor);
        }
      }
      if (run === generation.current) setDone(individuallyLocked.current.size === 0);
    } catch (err) {
      if (run === generation.current)
        setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (run === generation.current) {
        running.current = false;
        setBusy(false);
      }
    }
  }
  const read: Session["read"] = (post) => {
    const entry = entries.current.get(post.permlink);
    return post.author === owner && entry?.body === post.body
      ? entry?.plain
      : undefined;
  };
  return (
    <Context.Provider
      value={{ owner, count, busy, done, error, read, lock, lockPost, unlock }}
    >
      {children}
    </Context.Provider>
  );
}
