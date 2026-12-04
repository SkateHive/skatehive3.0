import test from "node:test";
import assert from "node:assert/strict";
import dhive from "@hiveio/dhive";
import { allPermlinks, prepareBatch, splitTransactions, verifyBatchWallet } from "../../../public/private-magposts/batch.mjs";
import { openPost } from "../../../public/private-magposts/crypto.mjs";

test("inclusive pagination and original-account filtering", async () => {
  const page = Array.from({length:20}, (_,i)=>({author:"xvlad",permlink:"p"+i}));
  const result = await allPermlinks("xvlad", async (_,args)=>args.start_permlink ?
    [page[19],{author:"other",permlink:"x"}, {author:"xvlad",permlink:"reply",depth:1}, {author:"xvlad",permlink:"last"}] : page, ()=>{});
  assert.equal(result.length,21);
  assert.equal(result.at(-1),"last");
  await assert.rejects(allPermlinks("xvlad", async ()=>page, ()=>{}));
});

test("recipient can open every independent edit, including compressed Unicode content", async () => {
  const recipient = dhive.PrivateKey.fromSeed("fixture");
  const posts = ["a","b","private"].map((permlink,i)=>({author:"xvlad",permlink,parent_author:"",parent_permlink:"hive-173115",
    title:"old "+permlink,body:i===0?"🛹".repeat(10000):"short",json_metadata:"{}"}));
  const plan = await prepareBatch({author:"xvlad", links:posts.map(p=>p.permlink),
    rpc: async ()=>[{name:"xvlad",memo_key:recipient.createPublic().toString()}], getPost:async id=>posts.find(p=>p.permlink===id),
    locked:p=>p.permlink==="private",dhive,progress:()=>{}});
  assert.deepEqual(plan.privateLinks,["private"]);
  assert.equal(plan.groups.length,1);
  assert.equal(plan.entries.length,2);
  try {
    globalThis.window = {hive_keychain:{requestVerifyKey:(author,memo,type,done)=>done({success:true,result:dhive.Memo.decode(recipient,memo)})}};
    await verifyBatchWallet("xvlad",plan.entries[0]);
    for (const {post,op,sealed} of plan.entries) {
      assert.equal(op[1].permlink,post.permlink);
      assert.equal((await openPost("xvlad",sealed.body,sealed.json_metadata)).body,post.body);
    }
  } finally {delete globalThis.window;}
  assert.equal(splitTransactions([{op:"a".repeat(40000)},{op:"b".repeat(40000)}]).length,2);
  assert.throws(()=>splitTransactions([{op:"a".repeat(65000)}]));
});
