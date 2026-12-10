import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "ethers";
import { validateHiveUsernameFormat } from "@/lib/utils/hiveAccountUtils";
import { createLoginChallenge, requestHost } from "@/lib/userbase/proofs";

/**
 * POST /api/userbase/auth/challenge  { type, identifier? }
 *
 * No session needed. Returns a short-lived challenge to sign before
 * /auth/bootstrap, /identities (Farcaster) or /merge. Stateless: nothing is
 * written. Hive and EVM get the `message` to sign; Farcaster gets the `nonce`
 * for the SIWF message (the fid is only known after signing).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const type = body?.type;
  const raw = typeof body?.identifier === "string" ? body.identifier.trim() : "";

  let identifier = "";
  if (type === "hive") {
    identifier = raw.toLowerCase();
    if (!validateHiveUsernameFormat(identifier).isValid) {
      return NextResponse.json({ error: "Invalid Hive handle" }, { status: 400 });
    }
  } else if (type === "evm") {
    if (!isAddress(raw)) {
      return NextResponse.json({ error: "Invalid address" }, { status: 400 });
    }
    identifier = raw.toLowerCase();
  } else if (type !== "farcaster") {
    return NextResponse.json({ error: "Unsupported identity type" }, { status: 400 });
  }

  try {
    return NextResponse.json(createLoginChallenge(type, identifier, requestHost(request)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Failed to create login challenge:", error);
    return NextResponse.json({ error: "Sign-in is not configured" }, { status: 500 });
  }
}
