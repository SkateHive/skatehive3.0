"use client";
import { useEffect, useState } from "react";
import { callHiveApi } from "@/lib/hive/client-proxy";
import { hasPrivateContent, publicPostPreview } from "@/lib/hive/privatePostPreview";
import { Discussion } from "@hiveio/dhive";

// Client hooks for the curated magazine served by the ops portal.
//   useCuratedMagazine() — the current (latest published) edition, mapped to the
//     flipbook's Discussion shape. Used by the blog MagazineModal + as the
//     default preview. Falls back to the community feed when nothing published.
//   useMagazineIssues() — the accumulating archive (covers) for the selector.
//   fetchMagazineIssue(number) — one edition (posts + cover) for opening it.
const MAGAZINE_API =
  process.env.NEXT_PUBLIC_MAGAZINE_API || "https://skatehive.reelflip.com";

type PortalPost = {
  author: string;
  permlink: string;
  title: string;
  body: string;
  created: string;
  payout?: number;
  thumbnail?: string | null;
};

export type MagazineIssueSummary = {
  number: number;
  title: string;
  coverUrl: string | null;
  publishedAt: string | null;
  postCount: number;
  active: boolean;
};

/** The portal snapshots article bodies at curation time. Check their current chain
 * revision before rendering a snapshot, since an author may have locked it since. */
async function mapPortalPosts(raw: unknown): Promise<Discussion[]> {
  const posts = Array.isArray(raw) ? (raw as PortalPost[]) : [];
  const resolved = await Promise.all(posts.map(async (p) => {
    try {
      const current: Discussion = await callHiveApi("condenser_api.get_content", [p.author, p.permlink]);
      if (current?.author !== p.author || current.permlink !== p.permlink) return null;
      if (hasPrivateContent(current)) return publicPostPreview(current);
      return {
        ...current,
        title: p.title,
        body: p.body,
        pending_payout_value: `${(p.payout ?? 0).toFixed(3)} HBD`,
        json_metadata: JSON.stringify({ image: p.thumbnail ? [p.thumbnail] : [] }),
      } as Discussion;
    } catch { return null; }
  }));
  return resolved.filter((post): post is Discussion => post !== null);
}

export function useCuratedMagazine(enabled: boolean = true): { curated: Discussion[] | null; coverUrl: string | null; loaded: boolean } {
  const [curated, setCurated] = useState<Discussion[] | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setLoaded(true);
      return;
    }
    let live = true;
    fetch(`${MAGAZINE_API}/api/magazine/current?project=skatehive`)
      .then((r) => (r.ok ? r.json() : null))
      .then(async (data) => {
        const mapped = await mapPortalPosts(data?.posts);
        if (!live) return;
        if (mapped.length > 0) {
          setCurated(mapped);
          setCoverUrl(data?.issue?.coverUrl ?? null);
        }
        setLoaded(true);
      })
      .catch(() => {
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [enabled]);

  return { curated, coverUrl, loaded };
}

/** The accumulating published-edition archive (newest first) for the cover selector. */
export function useMagazineIssues(): { issues: MagazineIssueSummary[]; loaded: boolean } {
  const [issues, setIssues] = useState<MagazineIssueSummary[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`${MAGAZINE_API}/api/magazine/issues?project=skatehive`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!live) return;
        if (Array.isArray(data?.issues)) setIssues(data.issues as MagazineIssueSummary[]);
        setLoaded(true);
      })
      .catch(() => {
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, []);

  return { issues, loaded };
}

/** Posts + cover of a specific published edition (for opening a chosen cover). */
export async function fetchMagazineIssue(number: number): Promise<{ posts: Discussion[]; coverUrl: string | null }> {
  try {
    const r = await fetch(`${MAGAZINE_API}/api/magazine/issue?project=skatehive&number=${number}`);
    if (!r.ok) return { posts: [], coverUrl: null };
    const data = await r.json();
    return { posts: await mapPortalPosts(data?.posts), coverUrl: data?.issue?.coverUrl ?? null };
  } catch {
    return { posts: [], coverUrl: null };
  }
}
