import assert from "node:assert/strict";
import test from "node:test";
import type { Discussion } from "@hiveio/dhive";
import { checkDiscussionRoot } from "../discussionAccess";

test("direct nested reply links inherit a private root and fail closed when it is unavailable", async () => {
  const reply = {author:"reader",permlink:"old-reply",parent_author:"someone",depth:2,root_author:"writer",root_permlink:"post"} as unknown as Discussion;
  const root = {author:"writer",permlink:"post",parent_author:"",json_metadata:'{"encrypted":true}'} as Discussion;
  assert.equal(await checkDiscussionRoot(reply, async () => root), root);
  assert.equal(await checkDiscussionRoot(reply, async () => ({...root,json_metadata:"{}"})), reply);
  assert.equal(await checkDiscussionRoot(root, async () => {throw Error("unexpected request");}), root);
  await assert.rejects(checkDiscussionRoot(reply, async () => ({...root, author:"someone"})));
});

test("a nested reply inherits a private snap under a public daily container", async () => {
  const reply = {author:"reader",permlink:"nested",parent_author:"writer",parent_permlink:"snap",depth:2,
    root_author:"peak.snaps",root_permlink:"snap-container-123"} as unknown as Discussion;
  const snap = {author:"writer",permlink:"snap",parent_author:"peak.snaps",parent_permlink:"snap-container-123",json_metadata:'{"encrypted":true}'} as Discussion;
  assert.equal(await checkDiscussionRoot(reply, async () => snap), snap);
});
