import { isPrivatePost, openPost, PREFIX, sealPost, walletCall } from "./crypto.mjs";

const el = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const requestedAuthor = params.get("author") || "xvlad";
const author = /^[a-z][a-z0-9.-]{2,15}$/.test(requestedAuthor) ? requestedAuthor : "xvlad";
const seen = new Set();
const submitted = new Map();
let cursor = null;
let selected = null;
let busy = false;
el("account").textContent = "@" + author;
el("cover").src = location.pathname.startsWith("/private-magposts/") ? "../images/private-post-noise.png" : "./private-post-noise.png";

async function rpc(method, params) {
  let error;
  for (const url of ["https://api.hive.blog", "https://api.deathwing.me"]) {
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        cache: "no-store", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error("Hive HTTP " + response.status);
      const data = await response.json();
      if (data.error) throw new Error(data.error.message);
      return data.result;
    } catch (e) { error = e; }
  }
  throw error;
}

function locked(post) {
  return isPrivatePost(post.json_metadata) || post.body?.startsWith(PREFIX);
}

function permlinkFrom(input) {
  const text = input.trim();
  if (/^[a-z0-9-]+$/.test(text)) return text;
  const path = new URL(text, location.origin).pathname.replace(/\/$/, "").split("/");
  if (path.at(-2)?.replace(/^@/, "") !== author || !/^[a-z0-9-]+$/.test(path.at(-1))) {
    throw new Error("Use o link de uma publicação de @" + author + ".");
  }
  return path.at(-1);
}

async function getPost(permlink) {
  const post = await rpc("condenser_api.get_content", [author, permlink]);
  if (post?.author !== author || post?.permlink !== permlink || post.parent_author !== "" || !post.body) {
    throw new Error("Publicação original não encontrada nesta conta.");
  }
  const pending = submitted.get(permlink);
  if (pending && version(post) === pending.before) return pending.after;
  submitted.delete(permlink);
  return post;
}

function show(post) {
  selected = post;
  el("review").hidden = false;
  el("identity").textContent = "@" + author + "/" + post.permlink;
  el("title").textContent = locked(post) ? "Publicação criptografada" : post.title;
  el("excerpt").textContent = locked(post) ? "Só eu" : post.body.slice(0, 1200);
  el("action").textContent = locked(post) ? "Abrir com a chave de memo" : "Criptografar este post · Só eu";
}

async function run(action) {
  if (busy) return;
  busy = true;
  document.querySelectorAll("button").forEach(button => button.disabled = true);
  el("status").textContent = "Carregando…";
  try { await action(); }
  catch (e) { el("status").textContent = e.message || "Não foi possível concluir."; }
  finally {
    busy = false;
    document.querySelectorAll("button").forEach(button => button.disabled = false);
  }
}

async function choose(permlink) {
  show(await getPost(permlink));
  el("status").textContent = "";
  el("review").scrollIntoView({ block: "nearest" });
}

async function more() {
  const page = await rpc("bridge.get_account_posts", {
    account: author, sort: "posts", limit: 20,
    ...(cursor && { start_author: author, start_permlink: cursor })
  });
  if (!Array.isArray(page)) throw new Error("Resposta inesperada da Hive.");
  for (const post of page) {
    if (post.author !== author || post.parent_author || seen.has(post.permlink)) continue;
    seen.add(post.permlink);
    const button = document.createElement("button");
    button.className = "item";
    button.dataset.permlink = post.permlink;
    button.textContent = locked(post) ? "🔒 " + post.permlink : post.title || post.permlink;
    button.onclick = () => run(() => choose(post.permlink));
    el("posts").append(button);
  }
  const next = page.at(-1)?.permlink;
  el("more").hidden = page.length < 20 || !next || cursor === next;
  cursor = next;
  el("status").textContent = "";
}

function version(post) {
  return JSON.stringify([post.author, post.permlink, post.parent_permlink, post.last_update, post.title, post.body, post.json_metadata]);
}

async function refreshPreview(url, permlink) {
  for (const delay of [0, 1800, 4000, 8000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const result = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ author, permlink }), credentials: "omit", signal: AbortSignal.timeout(7000) });
      if (result.status !== 409 && result.status !== 503) return;
    } catch { return; }
  }
}

el("more").onclick = () => run(more);
el("lookup").onsubmit = event => {
  event.preventDefault();
  run(() => choose(permlinkFrom(el("permlink").value)));
};
el("action").onclick = () => run(async () => {
  const reviewed = selected;
  const current = await getPost(reviewed.permlink);
  if (version(current) !== version(reviewed)) {
    show(current);
    throw new Error("O post mudou. Revise a versão atual antes de continuar.");
  }
  if (locked(current)) {
    const payload = await openPost(author, current.body, current.json_metadata);
    el("title").textContent = payload.title;
    el("excerpt").textContent = payload.body;
    el("status").textContent = "Aberto neste navegador.";
    return;
  }
  el("status").textContent = "Confirme na Keychain a proteção e a leitura de teste da chave de memo.";
  const metadata = JSON.parse(current.json_metadata || "{}");
  const sealed = await sealPost(author, { title: current.title, body: current.body, metadata }, current.parent_permlink);
  const operation = ["comment", { parent_author: "", parent_permlink: current.parent_permlink,
    author, permlink: current.permlink, ...sealed }];
  if (new TextEncoder().encode(JSON.stringify(operation)).length > 64000) {
    throw new Error("Esta publicação cifrada excede o tamanho suportado para uma edição Hive.");
  }
  const latest = await getPost(current.permlink);
  if (version(current) !== version(latest)) {
    show(latest);
    throw new Error("Houve outra edição durante a preparação. Revise o post atualizado.");
  }
  el("status").textContent = "Confira a edição deste post na Keychain.";
  const receipt = await walletCall("requestBroadcast", author, [operation], "Posting");
  // Once broadcast returns success, never offer the old plaintext edit again, even if RPC indexing lags.
  const after = { ...current, ...sealed };
  submitted.set(current.permlink, { before: version(current), after });
  show(after);
  for (const button of el("posts").children) {
    if (button.dataset.permlink === current.permlink) button.textContent = "🔒 " + current.permlink;
  }
  const refreshUrl = new URL("/api/private-posts/refresh", location.pathname.startsWith("/private-magposts/") ? location.origin : "https://skatehive.app");
  void refreshPreview(refreshUrl, current.permlink);
  el("status").textContent = "Edição enviada à Hive." + (receipt?.id ? " Transação " + receipt.id : "");
});
run(async () => {
  if (params.has("permlink")) await choose(permlinkFrom(params.get("permlink")));
  await more();
});
