import type { Discussion } from "@hiveio/dhive";
import { hasPrivateContent } from "./privatePostPreview";

// Condenser supplies root_author and root_permlink even for nested replies.
// A permalink to an old public reply must still open the locked thread on SkateHive.
export async function checkDiscussionRoot(post: Discussion, fetchPost: (author: string, permlink: string) => Promise<Discussion>) {
  if (!post.parent_author || hasPrivateContent(post)) return post;
  const { root_author, root_permlink } = post as Discussion & { root_author?: string; root_permlink?: string };
  const rootAuthor = root_author || (post.depth === 1 && post.parent_author);
  const rootPermlink = root_permlink || (post.depth === 1 && post.parent_permlink);
  if (!rootAuthor || !rootPermlink) throw new Error("Could not verify discussion root");
  if (rootAuthor === "peak.snaps" && rootPermlink.startsWith("snap-container-")) {
    let cursor = post;
    const visited = new Set<string>();
    while (cursor.parent_author !== rootAuthor || cursor.parent_permlink !== rootPermlink) {
      const id = cursor.parent_author + "/" + cursor.parent_permlink;
      if (!cursor.parent_author || visited.has(id)) throw new Error("Invalid snap ancestry");
      visited.add(id);
      const parent = await fetchPost(cursor.parent_author, cursor.parent_permlink);
      if (parent?.author !== cursor.parent_author || parent.permlink !== cursor.parent_permlink) throw new Error("Invalid snap parent");
      if (hasPrivateContent(parent)) return parent;
      cursor = parent;
    }
    return post;
  }
  const root = await fetchPost(rootAuthor, rootPermlink);
  if (root?.author !== rootAuthor || root.permlink !== rootPermlink || root.parent_author) throw new Error("Invalid discussion root");
  return hasPrivateContent(root) ? root : post;
}
