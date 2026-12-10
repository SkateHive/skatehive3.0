/**
 * Signed sign-in: challenge, Hive/EVM signature checks, and /auth/bootstrap
 * refusing to open a session without a proof. No network: Hive keys and EVM
 * wallets are generated here; Farcaster (needs an Optimism RPC) and Hive
 * account lookups are left to the manual run described in the PR.
 * Run with: npx tsx lib/userbase/__tests__/proofs.test.ts
 */
process.env.JWT_SECRET = "proofs-test-secret";
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:1";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";

import assert from "node:assert/strict";
import { PrivateKey, cryptoUtils, type Authority } from "@hiveio/dhive";
import { Wallet } from "ethers";
import { NextRequest } from "next/server";
import {
  buildLoginMessage,
  checkIdentityProof,
  createLoginChallenge,
  evmSignatureMatches,
  hiveSignatureSatisfiesPosting,
  LOGIN_CHALLENGE_TTL_MS,
  readLoginChallenge,
} from "../proofs";

const HOST = "skatehive.app";

function hiveSign(key: PrivateKey, message: string): string {
  return key.sign(cryptoUtils.sha256(Buffer.from(message))).toString();
}

function posting(keys: Array<[string, number]>, threshold = 1): Authority {
  return { weight_threshold: threshold, account_auths: [], key_auths: keys } as unknown as Authority;
}

(async () => {
  // Challenge round trip, and every binding it carries.
  {
    const now = 1_800_000_000_000;
    const { challenge, message, nonce } = createLoginChallenge("hive", "skater", HOST, now);
    const c = readLoginChallenge(challenge, { type: "hive", domain: HOST, identifier: "skater" }, now);
    assert.ok(c);
    assert.equal(c!.n, nonce);
    assert.equal(buildLoginMessage(c!), message);
    assert.match(message!, /Hive: @skater/);
    assert.match(message!, new RegExp(`Domain: ${HOST}`));

    const read = (o: Partial<{ type: any; domain: string; identifier: string }>, at = now) =>
      readLoginChallenge(challenge, { type: "hive", domain: HOST, identifier: "skater", ...o }, at);
    assert.equal(read({ identifier: "other" }), null, "other account");
    assert.equal(read({ type: "evm" }), null, "other type");
    assert.equal(read({ domain: "evil.example" }), null, "other host");
    assert.equal(read({}, now + LOGIN_CHALLENGE_TTL_MS), null, "expired");
    assert.ok(read({}, now + LOGIN_CHALLENGE_TTL_MS - 1), "still valid just before expiry");

    const [body, sig] = challenge.split(".");
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), i: "victim" })
    ).toString("base64url");
    assert.equal(
      readLoginChallenge(`${forged}.${sig}`, { type: "hive", domain: HOST, identifier: "victim" }, now),
      null,
      "edited payload"
    );
    assert.equal(readLoginChallenge(`${body}.x${sig.slice(1)}`, { type: "hive", domain: HOST, identifier: "skater" }, now), null);
    assert.equal(readLoginChallenge(undefined, { type: "hive", domain: HOST, identifier: "skater" }, now), null);

    const fc = createLoginChallenge("farcaster", "ignored", HOST, now);
    assert.equal(fc.message, null, "Farcaster signs a SIWF message, not ours");
    assert.ok(readLoginChallenge(fc.challenge, { type: "farcaster", domain: HOST }, now));
  }

  // Hive: the signature must come from a posting key that can act alone.
  {
    const key = PrivateKey.fromSeed("proofs-test-posting");
    const other = PrivateKey.fromSeed("proofs-test-other");
    const pub = key.createPublic().toString();
    const message = "Sign in to Skatehive\n\nHive: @skater";
    const signature = hiveSign(key, message);

    assert.equal(hiveSignatureSatisfiesPosting(posting([[pub, 1]]), message, signature, pub), true);
    assert.equal(hiveSignatureSatisfiesPosting(posting([[pub, 1]]), message, signature), true, "no public key given");
    assert.equal(hiveSignatureSatisfiesPosting(posting([[pub, 1]]), message + "x", signature), false, "other message");
    assert.equal(
      hiveSignatureSatisfiesPosting(posting([[other.createPublic().toString(), 1]]), message, signature),
      false,
      "key not on the account"
    );
    assert.equal(hiveSignatureSatisfiesPosting(posting([[pub, 1]], 2), message, signature), false, "multisig");
    assert.equal(hiveSignatureSatisfiesPosting(posting([[pub, 1]]), message, "zz"), false, "garbage");
  }

  // EVM: the signature must recover to the address.
  {
    const wallet = Wallet.createRandom();
    const message = "Sign in to Skatehive\n\nWallet: x";
    const signature = await wallet.signMessage(message);
    assert.equal(evmSignatureMatches(wallet.address.toLowerCase(), message, signature), true);
    assert.equal(evmSignatureMatches(Wallet.createRandom().address, message, signature), false);
    assert.equal(evmSignatureMatches(wallet.address, message + "x", signature), false);
    assert.equal(evmSignatureMatches(wallet.address, message, "0x1234"), false);

    const address = wallet.address.toLowerCase();
    const id = { type: "evm" as const, identifier: address, domain: HOST };
    const { challenge, message: toSign } = createLoginChallenge("evm", address, HOST);
    assert.equal(await checkIdentityProof({}, id), "proof_required");
    assert.equal(await checkIdentityProof({ challenge }, id), "proof_required");
    assert.equal(await checkIdentityProof({ challenge: "x.y", signature: "0x00" }, id), "invalid_proof");
    assert.equal(await checkIdentityProof({ challenge, signature: await wallet.signMessage(toSign!) }, id), null);

    // A challenge is tied to the address it was issued for.
    const theirs = createLoginChallenge("evm", Wallet.createRandom().address.toLowerCase(), HOST);
    assert.equal(
      await checkIdentityProof({ challenge: theirs.challenge, signature: await wallet.signMessage(theirs.message!) }, id),
      "invalid_proof"
    );
    // Farcaster needs the SIWF message too.
    const fc = createLoginChallenge("farcaster", "", HOST);
    assert.equal(
      await checkIdentityProof({ challenge: fc.challenge, signature: "0x00" }, { type: "farcaster", identifier: "1", domain: HOST }),
      "proof_required"
    );
  }

  // /auth/bootstrap opens nothing without a proof, for every identity type
  // (the proof check runs before any database access).
  {
    const { POST } = await import("../../../app/api/userbase/auth/bootstrap/route");
    const call = (body: unknown) =>
      POST(
        new NextRequest(`https://${HOST}/api/userbase/auth/bootstrap`, {
          method: "POST",
          headers: { "content-type": "application/json", host: HOST },
          body: JSON.stringify(body),
        })
      );
    for (const body of [
      { type: "hive", identifier: "skatehive" },
      { type: "evm", identifier: Wallet.createRandom().address },
      { type: "farcaster", identifier: "3" },
    ]) {
      const res = await call(body);
      assert.equal(res.status, 401, `${body.type} without proof`);
      assert.deepEqual(await res.json(), { error: "proof_required" });
      assert.equal(res.headers.get("set-cookie"), null, "no session cookie");
    }
    const res = await call({
      type: "hive",
      identifier: "skatehive",
      challenge: createLoginChallenge("hive", "someoneelse", HOST).challenge,
      signature: "00",
    });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: "invalid_proof" });
  }

  console.log("proofs.test.ts: all passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
