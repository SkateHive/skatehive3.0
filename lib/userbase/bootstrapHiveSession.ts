import { KeyTypes } from "@aioha/aioha";
import type { useAioha } from "@aioha/react-ui";
import { bootstrapSession, requestLoginChallenge } from "@/lib/userbase/loginProof";

/** Signature of a /auth/challenge message by the account's posting key. */
export interface HiveLoginProof {
  challenge: string;
  signature: string;
  publicKey?: string;
}

/** The part of aioha used to sign a challenge. */
type HiveMessageSigner = Pick<ReturnType<typeof useAioha>["aioha"], "signMessage">;

/**
 * Signs a fresh challenge with the posting key of the connected account. Used
 * when there is no login signature to reuse (account switch, a Hive session
 * restored from a previous visit).
 */
export async function signHiveLoginProof(
  signer: HiveMessageSigner,
  username: string
): Promise<HiveLoginProof> {
  const handle = username.trim().toLowerCase();
  const { challenge, message } = await requestLoginChallenge("hive", handle);
  const signed = await signer.signMessage(message!, KeyTypes.Posting);
  if (!signed.success) throw new Error(signed.error || "Signature was not given.");
  return { challenge, signature: signed.result, publicKey: signed.publicKey };
}

/**
 * Turn a Hive account the user just proved they own into an app-account
 * (userbase) session. Callers should `await refresh()` from
 * UserbaseAuthContext afterwards so the new session is loaded into the UI.
 *
 * Throws on failure with a human-readable message.
 */
export async function bootstrapHiveSession(
  username: string,
  proof: HiveLoginProof
): Promise<void> {
  const handle = username.trim().toLowerCase();
  await bootstrapSession({
    type: "hive",
    identifier: handle,
    handle,
    display_name: handle,
    avatar_url: `https://images.hive.blog/u/${handle}/avatar`,
    challenge: proof.challenge,
    signature: proof.signature,
    public_key: proof.publicKey,
  });
}
