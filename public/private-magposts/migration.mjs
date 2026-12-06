import { allPermlinks, confirmRevision, waitForEditSlot } from "./batch.mjs";
import {
  openWithPassword,
  openPost,
  sealPost,
  walletCall,
  isPrivatePost,
  PREFIX,
} from "./crypto.mjs";
import { inScope } from "./scope.mjs";

export async function listMigrationPosts(author, rpc, progress, snapsOnly = false) {
  const rows = new Map();
  for (const kind of snapsOnly ? ["snaps"] : ["posts", "snaps"]) {
    await allPermlinks(
      author,
      rpc,
      () => progress(rows.size),
      kind,
      (post) => {
        rows.set(post.permlink, {
          permlink: post.permlink,
          title: post.title,
          locked:
            isPrivatePost(post.json_metadata) || post.body?.startsWith(PREFIX),
        });
        return true;
      },
    );
  }
  return [...rows.values()];
}

export async function listFollowers(author, rpc) {
  const names = new Set();
  let cursor = "";
  const cursors = new Set();
  for (;;) {
    const page = await rpc("condenser_api.get_followers", [
      author,
      cursor,
      "blog",
      100,
    ]);
    if (!Array.isArray(page)) throw new Error("Invalid Hive follower list");
    for (const row of page) {
      if (
        row.following === author &&
        row.what.includes("blog") &&
        row.follower !== author
      )
        names.add(row.follower);
    }
    if (page.length < 100) return [...names].sort();
    cursor = page.at(-1).follower;
    if (!cursor || cursors.has(cursor))
      throw new Error("Hive pagination stalled");
    cursors.add(cursor);
  }
}

export async function recipientKeys(author, approved, rpc) {
  const followers = approved.length
    ? new Set(await listFollowers(author, rpc))
    : new Set();
  if (approved.some((name) => !followers.has(name)))
    throw new Error("Follower list changed. Refresh the selection.");
  const names = [...new Set([author, ...approved])];
  const keys = new Map();
  for (let i = 0; i < names.length; i += 100) {
    const batch = names.slice(i, i + 100);
    const accounts = await rpc("condenser_api.get_accounts", [batch]);
    for (const account of accounts) {
      if (!batch.includes(account.name) || keys.has(account.name))
        throw new Error("Unexpected account in Hive memo key response");
      keys.set(account.name, account.memo_key);
    }
  }
  for (const name of names)
    if (!keys.get(name)) throw new Error("Missing memo key: @" + name);
  return keys;
}

export async function loadMigrationPost(author, permlink, rpc) {
  const post = await rpc("condenser_api.get_content", [author, permlink]);
  if (
    post?.author !== author ||
    post.permlink !== permlink ||
    !post.body ||
    !(inScope(post, "posts") || inScope(post, "snaps"))
  )
    throw new Error("This item is not an original post or Snap by @" + author);
  return post;
}

function revision(post) {
  return JSON.stringify([
    post.last_update,
    post.parent_author,
    post.parent_permlink,
    post.title,
    post.body,
    post.json_metadata,
  ]);
}

export async function migrateOne({
  author,
  permlink,
  mode,
  password,
  keys,
  rpc,
  dhive,
  previousBlock,
  pendingOnly = false,
  assertActive,
}) {
  if (
    !["memo", "password", "followers"].includes(mode) ||
    (mode === "followers" && keys.size < 2)
  )
    throw new Error("Invalid audience");
  const post = await loadMigrationPost(author, permlink, rpc);
  const encrypted =
    isPrivatePost(post.json_metadata) || post.body.startsWith(PREFIX);
  if (pendingOnly && encrypted) return previousBlock;
  const meta = JSON.parse(post.json_metadata || "{}");
  if (encrypted && meta.encrypted?.keys?.[author]) {
    const existing = Object.keys(meta.encrypted.keys).sort();
    const requested = [...keys.keys()].sort();
    const sameRecipients =
      existing.length === requested.length &&
      existing.every((name, i) => name === requested[i]);
    if (sameRecipients && !meta.encrypted.password && mode !== "password")
      return previousBlock;
    if (sameRecipients && meta.encrypted.password && mode === "password") {
      try {
        await openWithPassword(author, post.body, meta, password);
        return previousBlock;
      } catch {
        /* Different password: the owner must unlock and reseal below. */
      }
    }
  }
  assertActive();
  const payload = encrypted
    ? await openPost(author, post.body, meta)
    : { title: post.title, body: post.body, metadata: meta };
  const sender = dhive.PrivateKey.fromSeed(
    Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join(""),
  );
  const wrap = (name, memo) =>
    dhive.Memo.encode(sender, dhive.PublicKey.fromString(keys.get(name)), memo);
  const wrapFollowers =
    mode === "followers"
      ? (memo) =>
          Object.fromEntries(
            [...keys.keys()]
              .filter((n) => n !== author)
              .map((n) => [n, wrap(n, memo)]),
          )
      : undefined;
  const sealed = await sealPost(
    author,
    payload,
    post.parent_permlink,
    wrap,
    (_, memo) => dhive.Memo.decode(sender, memo),
    mode === "password" ? password : undefined,
    wrapFollowers,
  );
  const op = [
    "comment",
    {
      author,
      permlink,
      parent_author: post.parent_author,
      parent_permlink: post.parent_permlink,
      ...sealed,
    },
  ];
  if (new TextEncoder().encode(JSON.stringify([op])).length > 64000)
    throw new Error("Hive transaction too large: " + permlink);
  if (!encrypted && !previousBlock) {
    assertActive();
    await openPost(author, sealed.body, sealed.json_metadata);
  }
  const block = await waitForEditSlot(
    author,
    keys.get(author),
    rpc,
    previousBlock,
  );
  if (
    revision(post) !== revision(await loadMigrationPost(author, permlink, rpc))
  )
    throw new Error("Post changed: " + permlink);
  assertActive();
  await walletCall("requestBroadcast", author, [op], "Posting");
  await confirmRevision({ post, sealed }, rpc);
  return block;
}
