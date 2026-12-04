import { inScope } from "./scope.mjs";
import { isPrivatePost, openPost, PREFIX, sealPost, walletCall } from "./crypto.mjs";

const el = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const requestedAuthor = params.get("author") || "xvlad";
const author = /^[a-z][a-z0-9.-]{2,15}$/.test(requestedAuthor) ? requestedAuthor : "xvlad";
const pendingOnly = params.get("mode") === "pending";
const kind = params.get("kind") === "snaps" ? "snaps" : "posts";
const otherScope = new URLSearchParams({author, kind: kind === "snaps" ? "posts" : "snaps"});
el("scopeLink").href = "?" + otherScope;
el("scopeLink").textContent = kind === "snaps" ? "Ver MagPosts" : "Ver snaps";
if (kind === "snaps") {
  document.title = "Snaps privados · SkateHive";
  el("heading").textContent = "Snaps privados";
  el("scan").textContent = "Criptografar todos os snaps";
}
el("pendingLink").href = "?" + new URLSearchParams({mode:"pending", author});
if (pendingOnly) {
  if (params.get("author") !== author) {
    el("status").textContent = "Abra a fila pelo perfil da sua conta Hive.";
    el("bulk").hidden = true;
    document.querySelector(".layout").hidden = true;
    throw new Error("Conta Hive ausente ou inválida.");
  }
  el("pendingLink").hidden = true;
  document.title = "Criptografar pendentes · SkateHive";
  el("heading").textContent = "Criptografar pendentes";
  el("scan").textContent = "Atualizar prévia";
  el("scopeLink").hidden = true;
  document.querySelector(".layout").hidden = true;
}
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
  if (post?.author !== author || post?.permlink !== permlink || !(pendingOnly ? inScope(post, "posts") || inScope(post, "snaps") : inScope(post, kind)) || !post.body) {
    throw new Error("Publicação original não encontrada nesta conta.");
  }
  const pending = submitted.get(permlink);
  if (pending && version(post) === pending.before) return pending.after;
  submitted.delete(permlink);
  return post;
}

function show(post) {
  el("comments").hidden = true;
  el("thread").replaceChildren();
  selected = post;
  el("review").hidden = false;
  el("identity").textContent = "@" + author + "/" + post.permlink;
  el("title").textContent = locked(post) ? "Publicação criptografada" : post.title;
  el("excerpt").textContent = locked(post) ? "Só eu" : post.body.slice(0, 1200);
  el("action").textContent = locked(post) ? "Abrir com a chave de memo" : "Criptografar este post · Só eu";
}

async function loadReplies(parent, container) {
  const view = document.createElement("div");
  container.replaceChildren(view);
  view.textContent = "Carregando comentários…";
  try {
    const rows = await rpc("condenser_api.get_content_replies", [parent.author, parent.permlink]);
    if (!view.isConnected) return;
    view.replaceChildren();
    const replies = rows.filter(reply => reply.parent_author === parent.author && reply.parent_permlink === parent.permlink);
    if (!replies.length) view.textContent = "Ainda não há comentários.";
    for (const reply of replies) {
      const item = document.createElement("article");
      const by = document.createElement("strong");
      by.textContent = "@" + reply.author;
      const body = document.createElement("pre");
      body.textContent = locked(reply) ? "Comentário criptografado" : reply.body;
      item.append(by, body);
      if (reply.children > 0 && !locked(reply)) {
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = "Respostas";
        const nested = document.createElement("div");
        details.append(summary, nested);
        details.ontoggle = () => {
          if (details.open && !nested.hasChildNodes()) void loadReplies(reply, nested);
        };
        item.append(details);
      }
      view.append(item);
    }
  } catch {
    if (!view.isConnected) return;
    const retry = document.createElement("button");
    retry.textContent = "Tentar novamente";
    retry.onclick = () => loadReplies(parent, container);
    view.replaceChildren("Falha ao carregar os comentários. ", retry);
  }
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
    account: author, sort: kind === "snaps" ? "comments" : "posts", limit: 20,
    ...(cursor && { start_author: author, start_permlink: cursor })
  });
  if (!Array.isArray(page)) throw new Error("Resposta inesperada da Hive.");
  for (const post of page) {
    if (post.author !== author || !inScope(post, kind) || seen.has(post.permlink)) continue;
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

function rememberEdit(current, sealed) {
  // Once broadcast returns success, never offer the old plaintext edit again, even if RPC indexing lags.
  const after = { ...current, ...sealed };
  submitted.set(current.permlink, { before: version(current), after });
  if (selected?.permlink === current.permlink) show(after);
  for (const button of el("posts").children) {
    if (button.dataset.permlink === current.permlink) button.textContent = "🔒 " + current.permlink;
  }
  const refreshUrl = new URL("/api/private-posts/refresh", location.pathname.startsWith("/private-magposts/") ? location.origin : "https://skatehive.app");
  void refreshPreview(refreshUrl, current.permlink);
}

el("more").onclick = () => run(more);
el("lookup").onsubmit = event => {
  event.preventDefault();
  run(() => choose(permlinkFrom(el("permlink").value)));
};
el("action").onclick = () => run(async () => {
  if (!el("comments").hidden) {
    show(selected);
    el("status").textContent = "";
    return;
  }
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
    el("comments").hidden = false;
    el("action").textContent = "Bloquear publicação";
    void loadReplies(current, el("thread"));
    el("status").textContent = "Aberto neste navegador.";
    return;
  }
  el("status").textContent = "Confirme na Keychain a proteção e a leitura de teste da chave de memo.";
  const metadata = JSON.parse(current.json_metadata || "{}");
  const sealed = await sealPost(author, { title: current.title, body: current.body, metadata }, current.parent_permlink);
  const operation = ["comment", { parent_author: current.parent_author, parent_permlink: current.parent_permlink,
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
  rememberEdit(current, sealed);
  el("status").textContent = "Edição enviada à Hive." + (receipt?.id ? " Transação " + receipt.id : "");
});
let plan;
const progress = message => { el("progress").textContent = message; };
async function scan() {
  plan = null;
  el("confirm").hidden = true;
  el("batchReview").hidden = true;
  el("batchItems").replaceChildren();
  el("status").textContent = "";
  const { allPermlinks, prepareBatch } = await import("./batch.mjs");
  if (!window.dhive) await new Promise((resolve, reject) => {
    const library = document.createElement("script");
    library.src = new URL("./vendor/dhive.js", import.meta.url).href;
    library.onload = resolve;
    library.onerror = () => reject(new Error("Não foi possível carregar a biblioteca Hive."));
    document.head.append(library);
  });
  const links = [];
  for (const scope of pendingOnly ? ["posts", "snaps"] : [kind]) {
    const label = scope === "snaps" ? "snaps" : "posts";
    const pageLinks = await allPermlinks(author, rpc,
      count => progress("Buscando " + label + "… " + count), scope,
      pendingOnly ? post => !locked(post) : undefined);
    links.push(...pageLinks);
  }
  plan = await prepareBatch({author, links, rpc, getPost, locked, dhive:window.dhive,
    progress: n => progress("Preparando a prévia: " + n + " de " + links.length)});
  el("summary").textContent = "@" + author + " · " + links.length + (pendingOnly ? " posts e snaps para conferir. " : kind === "snaps" ? " snaps da conta. " : " publicações originais em todas as comunidades. ") +
    plan.entries.length + " para criptografar em " + plan.entries.length + " transações, uma por bloco. " +
    (pendingOnly ? "" : plan.privateLinks.length + " já privadas. ") + plan.skipped.length + " fora do lote.";
  const descriptions = [
    ...plan.entries.map(({post}) => (post.title || "Sem título") + " · " + post.permlink),
    ...plan.skipped.map(([link, reason]) => link + " · Fora do lote: " + reason)
  ];
  for (const text of descriptions) {
    const li = document.createElement("li");
    li.textContent = text;
    el("batchItems").append(li);
  }
  el("batchReview").hidden = false;
  el("confirm").textContent = "Confirmar " + plan.entries.length + " edições na Keychain";
  el("confirm").hidden = !plan.entries.length;
  progress(plan.entries.length ? "Revise a lista antes de confirmar. Nenhuma edição foi enviada." : plan.skipped.length ? "Confira os itens fora do lote." : "Nenhuma publicação pendente.");
}
el("scan").onclick = () => run(scan);
el("confirm").onclick = () => run(async () => {
  if (!plan?.entries.length) return;
  const { verifyBatchWallet, waitForEditSlot, confirmRevision } = await import("./batch.mjs");
  let confirmed = 0;
  let already = 0;
  let previousBlock = 0;
  let stage = "Leitura de teste da chave de memo";
  try {
    progress(stage + " · confirme na Keychain.");
    await verifyBatchWallet(author, plan.entries[0]);
    for (const [index, entry] of plan.entries.entries()) {
      const label = (index + 1) + "/" + plan.entries.length + " · " + entry.post.permlink;
      stage = "Aguardando bloco · " + label;
      progress(stage);
      previousBlock = await waitForEditSlot(author, plan.memoKey, rpc, previousBlock);
      stage = "Conferindo versão · " + label;
      const post = await getPost(entry.post.permlink);
      if (locked(post)) { already++; continue; }
      if (version(post) !== version(entry.post)) throw new Error("O post mudou desde a prévia.");
      stage = "Assinatura de posting · " + label;
      progress(stage);
      await walletCall("requestBroadcast", author, [entry.op], "Posting");
      stage = "Aguardando inclusão na Hive · " + label;
      progress(stage);
      await confirmRevision(entry, rpc);
      confirmed++;
      rememberEdit(entry.post, entry.sealed);
    }
    progress("Concluído: " + confirmed + " edições confirmadas na Hive. " + already + " já privadas." +
      (plan.skipped.length ? " Fora da fila: " + plan.skipped.length + "." : ""));
  } catch (error) {
    progress(stage + " — " + error.message + " Edições confirmadas nesta fila: " + confirmed +
      ". Gere outra prévia para continuar com as pendentes.");
  } finally {
    el("status").textContent = "";
    el("confirm").hidden = true;
    plan = null;
  }
});

if (pendingOnly) {
  run(scan);
} else {
  run(async () => {
    if (params.has("permlink")) await choose(permlinkFrom(params.get("permlink")));
    await more();
  });
}
