import { checkDiscussionRoot } from "@/lib/hive/discussionAccess";
import type { Discussion } from "@hiveio/dhive";
import { publicPostPreview } from "@/lib/hive/privatePostPreview";

async function loadContent(author: string, permlink: string): Promise<Discussion> {
  const res = await fetch("https://api.hive.blog", {
    method: "POST",
    signal: AbortSignal.timeout(7000),
    headers: { "Content-Type": "application/json" },
    next: { revalidate: 86400, tags: [`hive-og:${author}/${permlink}`.slice(0, 256)] },
    body: JSON.stringify({
      jsonrpc: "2.0",
      method: "condenser_api.get_content",
      params: [author, permlink],
      id: 1,
    }),
  });

  if (!res.ok) throw new Error("Failed to fetch post");

  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "API error");
  if (data.result?.author !== author || data.result?.permlink !== permlink) throw new Error("Post not found");
  return data.result;
}

export async function getOgPost(author: string, permlink: string) {
  const raw = await loadContent(author, permlink);
  return {
    post: publicPostPreview(await checkDiscussionRoot(raw, loadContent)),
    cacheable: !raw.parent_author,
  };
}
