/**
 * Client side of signed sign-in: fetch a challenge from /auth/challenge, have
 * the identity's owner sign it, then send the signature to /auth/bootstrap
 * (see lib/userbase/proofs.ts for the server checks).
 */

export type LoginProofType = "hive" | "evm" | "farcaster";

export interface LoginChallengeResponse {
  challenge: string;
  nonce: string;
  /** What to sign for Hive and EVM; null for Farcaster (SIWF uses `nonce`). */
  message: string | null;
  expires_at: string;
}

export async function requestLoginChallenge(
  type: LoginProofType,
  identifier?: string
): Promise<LoginChallengeResponse> {
  const res = await fetch("/api/userbase/auth/challenge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, identifier }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.challenge) {
    throw new Error(data?.error || "Could not start sign-in. Please try again.");
  }
  return data;
}

/** POSTs a signed bootstrap payload; throws with a readable message on failure. */
export async function bootstrapSession(payload: Record<string, unknown>): Promise<void> {
  const res = await fetch("/api/userbase/auth/bootstrap", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(
      data?.error === "invalid_proof" || data?.error === "proof_required"
        ? "Could not confirm the signature. Please try again."
        : data?.error || "Failed to create your app account session."
    );
  }
}
