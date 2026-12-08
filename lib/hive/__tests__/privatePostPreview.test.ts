import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCKED_IMAGE, PREFIX } from "../privatePost";
import { hasPrivateContent, publicPostPreview } from "../privatePostPreview";
import { getOgPost } from "../ogPost";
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

test("share images for a reply use the private ancestor and omit the reply media", async t => {
  const reply = {author:"reader", permlink:"reply", body:"public reply", depth:1,
    parent_author:"skater", parent_permlink:"article", json_metadata:{image:["reply.jpg"]}};
  const parent = {author:"skater", permlink:"article", parent_author:"", body:"private body", json_metadata:{encrypted:true}};
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const {params} = JSON.parse(String(init.body));
    return Response.json({result: params[0] === "reader" ? reply : parent});
  });
  const {post, cacheable} = await getOgPost("reader", "reply");
  assert.equal(cacheable, false);
  assert.equal(post.title, "Private post");
  assert.doesNotMatch(JSON.stringify(post), /reply.jpg|public reply|private body/);
});
