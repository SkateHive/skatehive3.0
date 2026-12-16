import crypto from "crypto";
import type { Authority } from "@hiveio/dhive";
import { createAppClient, viemConnector } from "@farcaster/auth-client";
import { getAddress, verifyMessage } from "ethers";
import { createPublicClient, fallback, http } from "viem";
import { base } from "viem/chains";
import fetchAccount from "@/lib/hive/fetchAccount";
import { keySatisfiesPostingAuthority, verifyHiveSignature } from "@/lib/cofrinhos/auth";

/**
 * Proof that the caller controls a Hive account, an EVM wallet or a Farcaster
 * account, used to sign in and to link or merge identities.
 *
 * Challenges are stateless: an HMAC (JWT_SECRET) over the identity type, the
 * identifier, the site host and a short expiry, so issuing one writes nothing.
 * The Hive and EVM message is rebuilt from the challenge on the server, so the
 * client sends only the challenge and the signature. Farcaster signs a SIWF
 * message whose nonce is the challenge nonce (the fid is only known after).
 */

export type ProofType = "hive" | "evm" | "farcaster";

export const LOGIN_CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface LoginChallenge {
  /** Type of the identity being proven. */
  t: ProofType;
  /** Hive handle or lowercase EVM address; empty for Farcaster. */
  i: string;
  /** Host the challenge was issued for (SIWF `domain`). */
  d: string;
  /** Random nonce, hex. */
  n: string;
  /** Expiry, ms since epoch. */
  e: number;
}

function hmac(input: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured");
  return crypto.createHmac("sha256", secret).update(`userbase-login:${input}`).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/** The message the Hive or EVM owner signs. Deterministic from the challenge. */
export function buildLoginMessage(c: LoginChallenge): string {
  return [
    "Sign in to Skatehive",
    "",
    c.t === "hive" ? `Hive: @${c.i}` : `Wallet: ${c.i}`,
    `Domain: ${c.d}`,
    `Nonce: ${c.n}`,
    `Expires: ${new Date(c.e).toISOString()}`,
    "",
    "Signing only proves you own this account. It costs nothing and moves no funds.",
  ].join("\n");
}

export function createLoginChallenge(
  type: ProofType,
  identifier: string,
  domain: string,
  now = Date.now()
) {
  const payload: LoginChallenge = {
    t: type,
    i: type === "farcaster" ? "" : identifier,
    d: domain,
    n: crypto.randomBytes(16).toString("hex"),
    e: now + LOGIN_CHALLENGE_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return {
    challenge: `${body}.${hmac(body)}`,
    nonce: payload.n,
    message: type === "farcaster" ? null : buildLoginMessage(payload),
    expires_at: new Date(payload.e).toISOString(),
  };
}

/**
 * Returns the challenge when it is genuine, unexpired, for this type and host,
 * and (Hive/EVM) for this identifier. Null otherwise.
 */
export function readLoginChallenge(
  challenge: unknown,
  expected: { type: ProofType; domain: string; identifier?: string },
  now = Date.now()
): LoginChallenge | null {
  if (typeof challenge !== "string") return null;
  const [body, sig] = challenge.split(".");
  if (!body || !sig || !safeEqual(hmac(body), sig)) return null;
  let c: LoginChallenge;
  try {
    c = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (c.t !== expected.type || c.d !== expected.domain) return null;
  if (typeof c.e !== "number" || c.e <= now) return null;
  if (c.t !== "farcaster" && c.i !== expected.identifier) return null;
  return c;
}

/** Host the request was made to; the challenge is bound to it. */
export function requestHost(request: { headers: Headers }): string {
  return (request.headers.get("host") || "").toLowerCase();
}

/**
 * Can this signature over `message` act alone for the account's posting
 * authority? With no public key given, every posting key is tried (some
 * signers do not report which key signed). Delegated account_auths are not
 * resolved: only the account's own keys count.
 */
export function hiveSignatureSatisfiesPosting(
  posting: Authority | undefined,
  message: string,
  signature: string,
  publicKey?: string | null
): boolean {
  const keys = publicKey ? [publicKey.trim()] : (posting?.key_auths ?? []).map(([k]) => String(k));
  return keys.some(
    (key) => keySatisfiesPostingAuthority(posting, key) && verifyHiveSignature(message, signature, key)
  );
}

export async function verifyHiveProof(args: {
  handle: string;
  message: string;
  signature: string;
  publicKey?: string | null;
}): Promise<boolean> {
  try {
    const { account } = await fetchAccount(args.handle.toLowerCase());
    return hiveSignatureSatisfiesPosting(account.posting, args.message, args.signature, args.publicKey);
  } catch {
    return false;
  }
}

/** True when `signature` over `message` recovers to `address` (EOA). */
export function evmSignatureMatches(address: string, message: string, signature: string): boolean {
  try {
    return getAddress(verifyMessage(message, signature)) === getAddress(address);
  } catch {
    return false;
  }
}

// Server-side: prefer the server-only key; the browser key is domain-restricted
// and only kept as a fallback until ALCHEMY_API_KEY is set everywhere.
const ALCHEMY_KEY = process.env.ALCHEMY_API_KEY || process.env.NEXT_PUBLIC_ALCHEMY_KEY || "";
const makeBaseClient = () =>
  createPublicClient({
    chain: base,
    transport: fallback([
      ...(ALCHEMY_KEY ? [http(`https://base-mainnet.g.alchemy.com/v2/${ALCHEMY_KEY}`)] : []),
      http("https://mainnet.base.org"),
    ]),
  });
let baseClient: ReturnType<typeof makeBaseClient> | null = null;

/**
 * EOA signatures are checked offline. Smart wallets (ERC-1271/6492, e.g. the
 * Coinbase smart wallet) need a contract call.
 * shortcut: contract signatures are checked on Base only, where the app's
 * wallets live; add chains if users sign from smart wallets elsewhere.
 */
export async function verifyEvmProof(args: {
  address: string;
  message: string;
  signature: string;
}): Promise<boolean> {
  if (evmSignatureMatches(args.address, args.message, args.signature)) return true;
  if (!/^0x[0-9a-fA-F]+$/.test(args.signature)) return false;
  try {
    baseClient ??= makeBaseClient();
    return await baseClient.verifyMessage({
      address: getAddress(args.address) as `0x${string}`,
      message: args.message,
      signature: args.signature as `0x${string}`,
    });
  } catch {
    return false;
  }
}

let farcasterClient: ReturnType<typeof createAppClient> | null = null;

/**
 * Verifies a Sign In With Farcaster message against the challenge nonce and
 * host. Returns the fid that signed, or null. Accepts custody and auth
 * addresses, like the auth-kit client does.
 */
export async function verifyFarcasterProof(args: {
  challenge: LoginChallenge;
  message: string;
  signature: string;
}): Promise<string | null> {
  try {
    farcasterClient ??= createAppClient({
      ethereum: viemConnector({ rpcUrl: "https://mainnet.optimism.io" }),
    });
    const result = await farcasterClient.verifySignInMessage({
      nonce: args.challenge.n,
      domain: args.challenge.d,
      message: args.message,
      signature: args.signature as `0x${string}`,
      acceptAuthAddress: true,
    });
    if (result.isError || !result.success || !result.fid) return null;
    return String(result.fid);
  } catch {
    return null;
  }
}

export interface ProofBody {
  challenge?: unknown;
  signature?: unknown;
  public_key?: unknown;
  message?: unknown;
}

/**
 * Checks the proof fields of a request body for one identity. Returns null
 * when the proof is good, or the error code to send back ("proof_required"
 * when fields are missing, "invalid_proof" otherwise).
 */
export async function checkIdentityProof(
  body: ProofBody,
  identity: { type: ProofType; identifier: string; domain: string }
): Promise<null | "proof_required" | "invalid_proof"> {
  const { challenge, signature } = body;
  if (typeof challenge !== "string" || typeof signature !== "string" || !challenge || !signature) {
    return "proof_required";
  }
  const c = readLoginChallenge(challenge, {
    type: identity.type,
    domain: identity.domain,
    identifier: identity.identifier,
  });
  if (!c) return "invalid_proof";

  if (identity.type === "hive") {
    const publicKey = typeof body.public_key === "string" ? body.public_key : null;
    const ok = await verifyHiveProof({
      handle: identity.identifier,
      message: buildLoginMessage(c),
      signature,
      publicKey,
    });
    return ok ? null : "invalid_proof";
  }

  if (identity.type === "evm") {
    const ok = await verifyEvmProof({
      address: identity.identifier,
      message: buildLoginMessage(c),
      signature,
    });
    return ok ? null : "invalid_proof";
  }

  if (typeof body.message !== "string" || !body.message) return "proof_required";
  const fid = await verifyFarcasterProof({ challenge: c, message: body.message, signature });
  return fid === identity.identifier ? null : "invalid_proof";
}
