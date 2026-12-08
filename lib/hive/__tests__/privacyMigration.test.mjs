import test from "node:test";
import assert from "node:assert/strict";
import dhive from "@hiveio/dhive";
import {
  openPostAs,
  openWithPassword,
} from "../../../public/private-magposts/crypto.mjs";
import {
  migrateOne,
  recipientKeys,
} from "../../../public/private-magposts/migration.mjs";

test("public Snap → approved followers → password → only me; prior revisions retain their audience", async () => {
  const author = "skater",
    permlink = "original-snap";
  const wallets = new Map(
    ["skater", "friend", "other"].map((name) => [
      name,
      dhive.PrivateKey.fromSeed("test fixture " + name),
    ]),
  );
  const pub = (name) => wallets.get(name).createPublic().toString();
  let post = {
    author,
    permlink,
    depth: 1,
    parent_author: "peak.snaps",
    parent_permlink: "snap-container-day",
    title: "",
    body: "secret spot",
    json_metadata: '{"tags":["skate"]}',
    last_update: "0",
  };
  const rpc = async (method, params) => {
    if (method.endsWith("get_followers"))
      return [{ following: author, follower: "friend", what: ["blog"] }];
    if (method.endsWith("get_accounts"))
      return params[0].map((name) => ({ name, memo_key: pub(name) }));
    if (method.endsWith("get_content")) return { ...post };
    if (method.endsWith("find_accounts"))
      return {
        accounts: [
          {
            name: author,
            memo_key: pub(author),
            last_post_edit: "2026-01-01T00:00:00",
          },
        ],
      };
    if (method.endsWith("get_dynamic_global_properties"))
      return { time: "2026-02-01T00:00:00", head_block_number: 100 };
    throw Error(method);
  };
  let broadcasts = 0;
  globalThis.window = {
    hive_keychain: {
      requestVerifyKey(account, memo, role, cb) {
        cb({
          success: true,
          result: dhive.Memo.decode(wallets.get(account), memo),
        });
      },
      requestBroadcast(signer, [[, op]], role, cb) {
        assert.equal(role, "Posting");
        assert.equal(signer, author);
        assert.equal(op.parent_author, "peak.snaps");
        broadcasts++;
        post = { ...post, ...op, last_update: String(broadcasts) };
        cb({ success: true });
      },
    },
  };
  try {
    const both = await recipientKeys(author, ["friend"], rpc);
    const owner = await recipientKeys(author, [], rpc);
    await assert.rejects(recipientKeys(author, ["other"], rpc));
    const password = "a very long test password";
    const run = (mode, keys, pendingOnly = false) =>
      migrateOne({
        author,
        permlink,
        mode,
        keys,
        password,
        rpc,
        dhive,
        previousBlock: 0,
        pendingOnly,
        assertActive() {},
      });
    await run("followers", both);
    await run("memo", owner, true);
    assert.equal(broadcasts, 1, "a pending-only batch preserves a post already encrypted for followers");
    const old = { ...post };
    const read = (name, row = post) =>
      openPostAs(name, author, row.body, row.json_metadata);
    assert.equal((await read("friend")).body, "secret spot");
    await assert.rejects(read("other"));
    await run("followers", both);
    assert.equal(broadcasts, 1);
    await run("password", owner);
    assert.equal(
      (await openWithPassword(author, post.body, post.json_metadata, password))
        .body,
      "secret spot",
    );
    await assert.rejects(read("friend"));
    await run("password", owner);
    assert.equal(broadcasts, 2);
    await run("memo", owner);
    assert.equal((await read(author)).body, "secret spot");
    await assert.rejects(
      openWithPassword(author, post.body, post.json_metadata, password),
    );
    assert.equal((await read("friend", old)).body, "secret spot");
    await run("memo", owner);
    assert.equal(broadcasts, 3);
  } finally {
    delete globalThis.window;
  }
});

test("memo recipients are limited to the requested accounts", async () => {
  await assert.rejects(recipientKeys("skater", [], async () => [
    {name: "skater", memo_key: "owner"}, {name: "other", memo_key: "unrequested"},
  ]), /Unexpected account/);
});
