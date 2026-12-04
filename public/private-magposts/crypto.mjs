// Shared by the static migration tool and the SkateHive web client.
export const LOCKED_IMAGE = "https://skatehive.app/images/private-post-noise.png";
// Permanent location for syndicated clients, including before SkateHive deploys the new reader.
const publishedImage = "https://raw.githubusercontent.com/SkateHive/skatehive3.0/8583c49923a73882b90c7b25619d88c3e153fe6c/public/images/private-post-noise.png";
export const PREFIX = "skatehive:encrypted:v1:";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function base64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function bytes(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

function metadataObject(value) {
  return typeof value === "string" ? JSON.parse(value || "{}") : value;
}

export function isPrivatePost(metadata) {
  try { return Boolean(metadataObject(metadata)?.encrypted); }
  catch { return false; }
}

export function walletCall(method, ...args) {
  const wallet = globalThis.window?.hive_keychain;
  if (typeof wallet?.[method] !== "function") {
    throw new Error("Abra este site em um navegador com Hive Keychain e habilite a chave de memo da conta.");
  }
  return new Promise((resolve, reject) => {
    wallet[method](...args, response => {
      if (response?.success === true) resolve(response.result);
      else reject(new Error(response?.message || "Pedido cancelado na carteira."));
    });
  });
}

export async function openPost(author, body, metadata) {
  const envelope = metadataObject(metadata)?.encrypted;
  if (envelope?.v !== 1 || envelope.alg !== "aes-256-gcm" || !body.startsWith(PREFIX)) {
    throw new Error("Formato de publicação criptografada desconhecido.");
  }
  const wrapped = envelope.keys?.[author];
  if (typeof wrapped !== "string" || !wrapped.startsWith("#")) throw new Error("Chave de leitura ausente.");
  const memo = await walletCall("requestVerifyKey", author, wrapped, "Memo");
  const raw = bytes(String(memo).replace(/^#/, ""));
  if (raw.length !== 32) throw new Error("Chave de leitura inválida.");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({
    name: "AES-GCM", iv: bytes(envelope.iv), additionalData: encoder.encode(PREFIX + author)
  }, key, bytes(body.slice(PREFIX.length)));
  return JSON.parse(decoder.decode(plaintext));
}

export async function sealPost(author, payload, parentPermlink) {
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
  const plaintext = JSON.stringify(payload);
  const ciphertext = await crypto.subtle.encrypt({
    name: "AES-GCM", iv, additionalData: encoder.encode(PREFIX + author)
  }, key, encoder.encode(plaintext));
  const wrapped = await walletCall("requestEncodeMessage", author, author, "#" + base64(rawKey), "Memo");
  if (typeof wrapped !== "string" || !/^#[1-9A-HJ-NP-Za-km-z]{60,}$/.test(wrapped)) {
    throw new Error("A carteira não retornou uma chave de memo cifrada.");
  }
  const body = PREFIX + base64(new Uint8Array(ciphertext));
  const json_metadata = JSON.stringify({
    app: "skatehive/private-v1", tags: /^[a-z0-9-]+$/.test(parentPermlink) ? [parentPermlink] : [],
    image: [publishedImage], thumbnail: [publishedImage], encrypted: { v: 1, alg: "aes-256-gcm", iv: base64(iv), keys: { [author]: wrapped } }
  });
  // Exercise the actual wallet's recovery path before allowing a public edit.
  if (JSON.stringify(await openPost(author, body, json_metadata)) !== plaintext) {
    throw new Error("Falha ao verificar a recuperação da publicação.");
  }
  return { title: "Private post", body, json_metadata };
}
