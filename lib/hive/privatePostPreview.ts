import { isPrivatePost, LOCKED_IMAGE, PREFIX } from "./privatePost";

type PreviewSource = { title?: string; body?: string; json_metadata?: unknown };

export function hasPrivateContent(post: PreviewSource): boolean {
  // Some feed services retain the body but omit the original json_metadata.
  return post.body?.startsWith(PREFIX) === true || isPrivatePost(post.json_metadata);
}

/** Strip all private preview fields before passing an item to a public renderer. */
export function publicPostPreview<T extends PreviewSource>(post: T): T {
  if (!hasPrivateContent(post)) return post;
  return {
    ...post,
    title: "Private post",
    body: "This post is encrypted.",
    json_metadata: JSON.stringify({ encrypted: true, image: [LOCKED_IMAGE], thumbnail: [LOCKED_IMAGE] }),
  };
}
