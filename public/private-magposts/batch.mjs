import { inScope } from "./scope.mjs";
import { openPost, sealPost } from "./crypto.mjs";

// An inclusive cursor repeats the last item at the start of the next page.
export async function allPermlinks(author, rpc, progress, kind = "posts", include = () => true) {
  const links = new Set();
  const cursors = new Set();
  let cursor;
  while (true) {
    const page = await rpc("bridge.get_account_posts", {account: author, sort: kind === "snaps" ? "comments" : "posts", limit: 20,
      ...(cursor && {start_author: author, start_permlink: cursor})});
    if (!Array.isArray(page)) throw new Error("A Hive devolveu uma página inválida.");
    for (const post of page) {
      if (post.author === author && inScope(post, kind) && include(post)) links.add(post.permlink);
    }
    progress(links.size);
    if (page.length < 20) return [...links];
    cursor = page.at(-1).permlink;
    if (!cursor || cursors.has(cursor)) throw new Error("A listagem da Hive não avançou. Tente novamente.");
    cursors.add(cursor);
  }
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// Consensus permits one comment edit by the same account per block.
export async function waitForEditSlot(author, memoKey, rpc, previousBlock, sleep = pause) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const [head, result] = await Promise.all([
      rpc("condenser_api.get_dynamic_global_properties", []),
      rpc("database_api.find_accounts", {accounts: [author]})
    ]);
    const account = result.accounts.find(row => row.name === author);
    if (account?.memo_key !== memoKey) throw new Error("A chave de memo mudou. Gere outra prévia.");
    if (head.head_block_number > previousBlock &&
        Date.parse(head.time + "Z") - Date.parse(account.last_post_edit + "Z") >= 3000) return head.head_block_number;
    await sleep(1500);
  }
  throw new Error("O nó Hive ainda não confirmou um bloco disponível para a próxima edição.");
}

export async function confirmRevision(entry, rpc, sleep = pause) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const post = await rpc("condenser_api.get_content", [entry.post.author, entry.post.permlink]);
    if (post?.author === entry.post.author && post.permlink === entry.post.permlink && post.body === entry.sealed.body &&
        post.json_metadata === entry.sealed.json_metadata) return;
    await sleep(1500);
  }
  throw new Error("A carteira aceitou o envio, mas a revisão ainda não apareceu na Hive. Confira o post antes de retomar.");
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
      const op = ["comment", { parent_author:post.parent_author, parent_permlink:post.parent_permlink,
        author, permlink:post.permlink, ...sealed }];
      const entry = {post, op, sealed};
      if (new TextEncoder().encode(JSON.stringify([op])).length > 64000) {
        skipped.push([post.permlink, "O post cifrado excede o tamanho de uma transação Hive."]);
        continue;
      }
      entries.push(entry);
    }
    progress(Math.min(offset + 5, links.length));
  }
  return {entries, privateLinks, skipped, memoKey:account.memo_key};
}

export async function verifyBatchWallet(author, entry) {
  const payload = await openPost(author, entry.sealed.body, entry.sealed.json_metadata);
  if (payload.body !== entry.post.body || payload.title !== entry.post.title) {
    throw new Error("A carteira não recuperou o post de teste.");
  }
}
