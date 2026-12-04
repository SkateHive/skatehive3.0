import test from "node:test";
import assert from "node:assert/strict";
import dhive from "@hiveio/dhive";
import { openPost, openWithPassword, sealPost, addPostPassword, hasPostPassword } from "../../../public/private-magposts/crypto.mjs";

test("password readers and the owner can independently recover a post", async () => {
  const owner = dhive.PrivateKey.fromSeed("unit test only");
  const wrap = (_, memo) => dhive.Memo.encode(owner, owner.createPublic(), memo);
  const unwrap = (_, memo) => dhive.Memo.decode(owner, memo);
  const password = "correct long test phrase";
  const data = {title:"secret clip",body:"hidden text",metadata:{private_images:[{cid:"fixture"}]}};
  const seal = pass => sealPost("xvlad", data, "hive-173115", wrap, unwrap, pass);
  const fresh = await seal(password);
  const legacy = await seal();
  assert.equal(hasPostPassword(legacy.json_metadata), false);
  await assert.rejects(openWithPassword("xvlad", legacy.body, legacy.json_metadata, password));
  await assert.rejects(addPostPassword("xvlad", legacy.body, legacy.json_metadata, "short", unwrap));
  const upgraded = await addPostPassword("xvlad", legacy.body, legacy.json_metadata, password, unwrap);
  for (const [body, metadata] of [[fresh.body,fresh.json_metadata],[legacy.body,upgraded]]) {
    assert.equal(hasPostPassword(metadata), true);
    assert.ok(!metadata.includes(password) && !metadata.includes(data.title));
    assert.deepEqual(await openWithPassword("xvlad", body, metadata, password),data);
    assert.deepEqual(await openPost("xvlad", body, metadata, unwrap),data);
    await assert.rejects(openWithPassword("xvlad",body,metadata,"incorrect"));
    await assert.rejects(openWithPassword("another",body,metadata,password));
  }
  const swapped = JSON.parse(fresh.json_metadata);
  swapped.encrypted.password = JSON.parse(upgraded).encrypted.password;
  await assert.rejects(openWithPassword("xvlad",fresh.body,swapped,password));
});
