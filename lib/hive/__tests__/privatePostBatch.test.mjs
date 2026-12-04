import test from "node:test";
import assert from "node:assert/strict";
import dhive from "@hiveio/dhive";
import { allPermlinks, prepareBatch, waitForEditSlot, confirmRevision, verifyBatchWallet } from "../../../public/private-magposts/batch.mjs";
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
  assert.equal(plan.entries.length,2);
  try {
    globalThis.window = {hive_keychain:{requestVerifyKey:(author,memo,type,done)=>done({success:true,result:dhive.Memo.decode(recipient,memo)})}};
    await verifyBatchWallet("xvlad",plan.entries[0]);
    for (const {post,op,sealed} of plan.entries) {
      assert.equal(op[1].permlink,post.permlink);
      assert.equal((await openPost("xvlad",sealed.body,sealed.json_metadata)).body,post.body);
    }
  } finally {delete globalThis.window;}
});

test("waits for both a new head block and the account edit interval", async () => {
  let i = 0;
  const rpc = async method => method === "database_api.find_accounts"
    ? {accounts:[{name:"xvlad", memo_key:"key", last_post_edit:"2026-12-04T10:00:03"}]}
    : {head_block_number:100+i, time:"2026-12-04T10:00:0"+(3*i)};
  assert.equal(await waitForEditSlot("xvlad","key",rpc,100,async()=>{i++}),102);
  const entry = {post:{author:"xvlad",permlink:"one"},sealed:{body:"encrypted",json_metadata:"new"}};
  let calls = 0;
  await confirmRevision(entry, async()=>({...entry.post, body:"encrypted", json_metadata: ++calls===1?"old":"new"}), async()=>{});
  assert.equal(calls,2);
});

test("snap migration selects direct daily-container snaps and retains their parent", async () => {
  const posts = [
    {author:"xvlad",permlink:"snap",parent_author:"peak.snaps",parent_permlink:"snap-container-123",depth:1,title:"",body:"hello",json_metadata:"{}"},
    {author:"xvlad",permlink:"reply",parent_author:"skater",parent_permlink:"snap",depth:2},
    {author:"xvlad",permlink:"other",parent_author:"peak.snaps",parent_permlink:"announcement",depth:1}
  ];
  const links = await allPermlinks("xvlad",async (_,params)=>{assert.equal(params.sort,"comments");return posts},()=>{},"snaps");
  assert.deepEqual(links,["snap"]);
  const key = dhive.PrivateKey.fromSeed("snap fixture");
  const plan = await prepareBatch({author:"xvlad",links,rpc:async()=>[{name:"xvlad",memo_key:key.createPublic().toString()}],
    getPost:async()=>posts[0],locked:()=>false,dhive,progress:()=>{}});
  assert.equal(plan.entries[0].op[1].parent_author,"peak.snaps");
  assert.equal(plan.entries[0].op[1].parent_permlink,"snap-container-123");
});
