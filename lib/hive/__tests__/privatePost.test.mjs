import test from "node:test";
import assert from "node:assert/strict";
import dhive from "@hiveio/dhive";
import { sealPost, openPost, PREFIX } from "../../../public/private-magposts/crypto.mjs";

test("only the author memo key opens a post and the public edit contains no original metadata", async () => {
  const key = dhive.PrivateKey.fromSeed("only for a local private post fixture");
  let reader = key;
  globalThis.window = { hive_keychain: {
    requestEncodeMessage(from, to, data, type, done) {
      assert.equal(from, to);
      assert.equal(type, "Memo");
      done({success: true, result: dhive.Memo.encode(key, key.createPublic(), data)});
    },
    requestVerifyKey(author, data, type, done) {
      done({success:true, result: dhive.Memo.decode(reader, data)});
    }
  }};
  try {
    const post = { title: "Secret clip", body: "Hidden spot", metadata: {image:["private-image"], location:"private coordinates"} };
    const sealed = await sealPost("xvlad", post, "hive-173115");
    const again = await sealPost("xvlad", post, "hive-173115");
    assert.notEqual(sealed.body, again.body);
    assert.ok(sealed.body.startsWith(PREFIX));
    for (const original of [post.title, post.body, post.metadata.image[0], post.metadata.location]) assert.ok(!JSON.stringify(sealed).includes(original));
    assert.deepEqual(await openPost("xvlad", sealed.body, sealed.json_metadata), post);
    await assert.rejects(openPost("other", sealed.body, sealed.json_metadata));
    const bad = sealed.body.replace(PREFIX, PREFIX + "AAAA");
    await assert.rejects(openPost("xvlad", bad, sealed.json_metadata));
    reader = dhive.PrivateKey.fromSeed("different local test key");
    await assert.rejects(openPost("xvlad", sealed.body, sealed.json_metadata));
  } finally { delete globalThis.window; }
});
