export function postPrivacyUrl(
  author: string,
  permlink?: string,
  mode?: string,
) {
  const params = new URLSearchParams({ author });
  if (permlink) params.set("permlink", permlink);
  if (mode) params.set("mode", mode);
  return "/settings/post-privacy?" + params;
}
