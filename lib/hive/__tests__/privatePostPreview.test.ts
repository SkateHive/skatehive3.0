import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCKED_IMAGE, PREFIX } from "../privatePost";
import { hasPrivateContent, publicPostPreview } from "../privatePostPreview";
import { privatePostHtml } from "../../markdown/privatePostHtml";
import { extractPostThumbnail } from "../../utils/postThumbnail";

test("private posts mask legacy titles, excerpts and every original image field", () => {
  const raw = {
    title: "Secret title",
    body: '<img src="https://original.test/photo.jpg">',
    json_metadata: JSON.stringify({ encrypted: { v: 1 }, image: ["leak"], thumbnail: ["leak"] }),
  };
  const preview = publicPostPreview(raw);
  assert.equal(preview.title, "Private post");
  assert.equal(hasPrivateContent(preview), true);
  assert.equal(extractPostThumbnail(raw), LOCKED_IMAGE);
  assert.equal(extractPostThumbnail(preview), LOCKED_IMAGE);
  assert.doesNotMatch(JSON.stringify(preview), /original|Secret|leak/);
  assert.match(raw.body, /original/);
});

test("feeds losing metadata still hide ciphertext, public posts retain their fields", () => {
  assert.equal(publicPostPreview({ body: PREFIX + "abc" }).body, "This post is encrypted.");
  const publicPost = { title: "Public", body: "Welcome" };
  assert.equal(publicPostPreview(publicPost), publicPost);
});

test("the local-only reader renders both legacy HTML and Markdown photos safely", () => {
  const rendered = privatePostHtml(
    '**Caption**\n\n<img src="https://example.org/legacy.jpg" onerror="fail()">\n\n![Photo](https://example.org/next.jpg)',
  );
  assert.match(rendered, /<strong>Caption<\/strong>/);
  assert.match(rendered, /src="https:\/\/example.org\/legacy.jpg"/);
  assert.match(rendered, /src="https:\/\/example.org\/next.jpg"/);
  assert.doesNotMatch(rendered, /onerror/);
});
