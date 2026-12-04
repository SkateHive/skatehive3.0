import { openPost, sealPost } from "./crypto.mjs";

// An inclusive cursor repeats the last item at the start of the next page.
export async function allPermlinks(author, rpc, progress) {
  const links = new Set();
  const cursors = new Set();
  let cursor;
  while (true) {
    const page = await rpc("bridge.get_account_posts", {account: author, sort: "posts", limit: 20,
      ...(cursor && {start_author: author, start_permlink: cursor})});
    if (!Array.isArray(page)) throw new Error("A Hive devolveu uma página inválida.");
    for (const post of page) {
      if (post.author === author && !post.parent_author && !post.depth) links.add(post.permlink);
    }
    progress(links.size);
    if (page.length < 20) return [...links];
    cursor = page.at(-1).permlink;
    if (!cursor || cursors.has(cursor)) throw new Error("A listagem da Hive não avançou. Tente novamente.");
    cursors.add(cursor);
  }
}

export function splitTransactions(entries) {
  const groups = [];
  let group = [];
  let size = 2;
  for (const entry of entries) {
    const bytes = new TextEncoder().encode(JSON.stringify(entry.op)).length + 1;
    if (bytes + 2 > 64000) throw new Error("O post cifrado excede o tamanho de uma transação Hive.");
    if (size + bytes > 64000) {
      groups.push(group);
      group = [];
      size = 2;
    }
    group.push(entry);
    size += bytes;
  }
  if (group.length) groups.push(group);
  return groups;
}

export async function prepareBatch({author, links, rpc, getPost, locked, dhive, progress}) {
  const accounts = await rpc("condenser_api.get_accounts", [ [author] ]);
  const account = accounts.find(a => a.name === author);
  if (!account?.memo_key) throw new Error("A conta não tem chave de memo disponível.");
  const recipient = dhive.PublicKey.fromString(account.memo_key);
  const entries = [], skipped = [], privateLinks = [];
  for (let offset = 0; offset < links.length; offset += 5) {
    const posts = await Promise.all(links.slice(offset, offset + 5).map(getPost));
    for (const post of posts) {
      if (locked(post)) { privateLinks.push(post.permlink); continue; }
      // Independent random sender and content key for every edit. The user's private key stays in Keychain.
      const seed = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2,"0")).join("");
      const sender = dhive.PrivateKey.fromSeed(seed);
      let metadata;
      try { metadata = JSON.parse(post.json_metadata || "{}"); }
      catch { skipped.push([post.permlink, "metadados inválidos"]); continue; }
      const sealed = await sealPost(author, { title:post.title, body:post.body, metadata }, post.parent_permlink,
        (_, memo) => dhive.Memo.encode(sender, recipient, memo), (_, memo) => dhive.Memo.decode(sender, memo));
      const op = ["comment", { parent_author:"", parent_permlink:post.parent_permlink,
        author, permlink:post.permlink, ...sealed }];
      const entry = {post, op, sealed};
      try { splitTransactions([entry]); }
      catch (error) { skipped.push([post.permlink, error.message]); continue; }
      entries.push(entry);
    }
    progress(Math.min(offset + 5, links.length));
  }
  return {groups:splitTransactions(entries), entries, privateLinks, skipped, memoKey:account.memo_key};
}

export async function verifyBatchWallet(author, entry) {
  const payload = await openPost(author, entry.sealed.body, entry.sealed.json_metadata);
  if (payload.body !== entry.post.body || payload.title !== entry.post.title) {
    throw new Error("A carteira não recuperou o post de teste.");
  }
}
