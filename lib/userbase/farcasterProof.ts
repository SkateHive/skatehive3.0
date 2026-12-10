import { bootstrapSession, requestLoginChallenge } from "@/lib/userbase/loginProof";

/**
 * Sign In With Farcaster as proof of a fid. The SIWF nonce is the nonce of a
 * server challenge (/auth/challenge), so the server can check the signed
 * message was made for this site, just now.
 *
 * The auth-kit island (components/farcaster) asks for the nonce when it opens
 * a channel and hands the completed sign-in back here. A caller that needs a
 * proof (linking, merging) waits in requestFarcasterProof; otherwise the
 * island uses it to open the app-account session.
 */

export interface FarcasterProof {
  challenge: string;
  message: string;
  signature: string;
  fid: string;
}

// Challenges handed out as SIWF nonces, by nonce, so several islands or a
// retry don't overwrite each other. They expire in minutes; keep the last few.
const pending = new Map<string, string>();
const MAX_PENDING = 8;
let waiter: { resolve: (p: FarcasterProof) => void; reject: (e: Error) => void } | null = null;

/** useSignIn `nonce`: a fresh server challenge for every sign-in attempt. */
export async function farcasterSignInNonce(): Promise<string> {
  const c = await requestLoginChallenge("farcaster");
  pending.set(c.nonce, c.challenge);
  if (pending.size > MAX_PENDING) pending.delete(pending.keys().next().value!);
  return c.nonce;
}

/** The proof of a completed sign-in, or null when it is not for our challenge. */
export function proofFromSignIn(data: any): FarcasterProof | null {
  const challenge = data?.nonce ? pending.get(data.nonce) : undefined;
  if (!challenge || !data?.message || !data?.signature || !data?.fid) return null;
  pending.delete(data.nonce);
  return {
    challenge,
    message: data.message,
    signature: data.signature,
    fid: String(data.fid),
  };
}

/** Gives a finished sign-in to the caller waiting for it. True if one was waiting. */
export function deliverFarcasterProof(proof: FarcasterProof | null): boolean {
  if (!waiter) return false;
  const w = waiter;
  waiter = null;
  if (proof) w.resolve(proof);
  else w.reject(new Error("Farcaster sign-in did not complete."));
  return true;
}

export function cancelFarcasterProof(): void {
  if (!waiter) return;
  const w = waiter;
  waiter = null;
  w.reject(new Error("Farcaster sign-in was cancelled."));
}

/** Runs Sign In With Farcaster (QR or deep link) and resolves with its proof. */
export function requestFarcasterProof(): Promise<FarcasterProof> {
  const auth = typeof window !== "undefined" ? (window as any).__farcasterAuth : null;
  if (!auth?.connect) {
    return Promise.reject(new Error("Farcaster sign-in is not available on this page."));
  }
  cancelFarcasterProof();
  return new Promise((resolve, reject) => {
    waiter = { resolve, reject };
    auth.connect();
  });
}

/** Opens the app-account session for the fid that signed `proof`. */
export async function bootstrapFarcasterSession(
  proof: FarcasterProof,
  profile: {
    username?: string | null;
    displayName?: string | null;
    pfpUrl?: string | null;
    custody?: string | null;
    verifications?: string[] | null;
  }
): Promise<void> {
  await bootstrapSession({
    type: "farcaster",
    identifier: proof.fid,
    handle: profile.username || null,
    display_name: profile.displayName || profile.username || "Skater",
    avatar_url: profile.pfpUrl || null,
    metadata: {
      custody: profile.custody || null,
      verifications: profile.verifications || [],
    },
    challenge: proof.challenge,
    message: proof.message,
    signature: proof.signature,
  });
}
