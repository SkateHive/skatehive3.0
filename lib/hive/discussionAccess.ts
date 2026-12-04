import type { Discussion } from "@hiveio/dhive";
import { hasPrivateContent } from "./privatePostPreview";

// Condenser supplies root_author and root_permlink even for nested replies.
// A permalink to an old public reply must still open the locked thread on SkateHive.
export async function checkDiscussionRoot(post: Discussion, fetchPost: (author: string, permlink: string) => Promise<Discussion>) {
  if (!post.parent_author) return post;
  const { root_author, root_permlink } = post as Discussion & { root_author?: string; root_permlink?: string };
  const rootAuthor = root_author || (post.depth === 1 && post.parent_author);
  const rootPermlink = root_permlink || (post.depth === 1 && post.parent_permlink);
  if (!rootAuthor || !rootPermlink) throw new Error("Could not verify discussion root");
  const root = await fetchPost(rootAuthor, rootPermlink);
  if (root?.author !== rootAuthor || root.permlink !== rootPermlink || root.parent_author) throw new Error("Invalid discussion root");
  return hasPrivateContent(root) ? root : post;
}
