import { NextRequest, NextResponse } from 'next/server';
import { uploadLimiter, getClientIP } from '@/lib/utils/rate-limiter';
import { logUpload } from '@/lib/utils/upload-logger';
import { createClient } from '@supabase/supabase-js';
import { PINATA_API_URL, IS_PINATA_CLOUD } from '@/lib/pinata/api';
import { resolveSessionUserId } from '@/lib/userbase/session';
import { getHiveUsername } from '@/lib/userbase/keyManagement';

const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase =
  supabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey, { auth: { autoRefreshToken: false, persistSession: false } })
    : null;

/**
 * Hive username of the signed-in userbase account, or null (keychain-only
 * users have no userbase session; their uploads stay unbound, as before).
 * Prefers the account behind a stored posting key, then the account's
 * verified Hive identity (wallet sign-in stores no key), primary first.
 */
async function sessionHiveUsername(request: NextRequest): Promise<string | null> {
  try {
    const userId = await resolveSessionUserId(request, supabase);
    if (!userId || !supabase) return null;
    const fromKey = await getHiveUsername(supabase, userId);
    if (fromKey) return fromKey;
    const { data } = await supabase
      .from('userbase_identities')
      .select('handle')
      .eq('user_id', userId)
      .eq('type', 'hive')
      .order('is_primary', { ascending: false })
      .limit(1);
    const handle = data?.[0]?.handle;
    return typeof handle === 'string' && handle ? handle.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Returns a single-use temporary JWT for direct client-side uploads to Pinata.
 * This avoids Vercel's 4.5MB body size limit by letting the browser
 * upload directly to Pinata's API.
 *
 * The temporary key is scoped to pinFileToIPFS only and expires after one use,
 * so the permanent PINATA_JWT is never exposed to the browser.
 *
 * GET /api/pinata/signed-url
 */
export async function GET(request: NextRequest) {
  const ip = getClientIP(request);
  const { allowed, resetIn } = uploadLimiter.check(ip);

  if (!allowed) {
    logUpload({ status: 'rate-limited', route: 'signed-url', ip });
    return NextResponse.json(
      { error: 'Rate limit exceeded', retryAfter: Math.ceil(resetIn / 1000) },
      { status: 429, headers: { 'Retry-After': Math.ceil(resetIn / 1000).toString() } }
    );
  }

  const pinataJwt = process.env.PINATA_JWT;
  if (!pinataJwt) {
    logUpload({ status: 'failed', route: 'signed-url', ip, error: 'Pinata not configured' });
    return NextResponse.json({ error: 'Pinata not configured' }, { status: 500 });
  }

  // Generate a single-use temporary API key scoped only to pinFileToIPFS.
  // The permanent PINATA_JWT stays server-side; the browser only ever sees
  // a key that auto-expires after one upload.
  // The self-hosted pinning service accepts `creator` and stamps it on the
  // upload's keyvalues, overriding whatever the browser sends. Pinata has no
  // such field, so it is only sent off Pinata.
  const creator = IS_PINATA_CLOUD ? null : await sessionHiveUsername(request);

  const keyResponse = await fetch(`${PINATA_API_URL}/users/generateApiKey`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${pinataJwt}`,
    },
    body: JSON.stringify({
      keyName: `temp-upload-${Date.now()}`,
      maxUses: 1,
      ...(creator && { creator }),
      permissions: {
        endpoints: {
          pinning: {
            pinFileToIPFS: true,
          },
        },
      },
    }),
  });

  if (!keyResponse.ok) {
    const errText = await keyResponse.text();
    logUpload({ status: 'failed', route: 'signed-url', ip, error: `Pinata key generation failed: ${errText}` });
    return NextResponse.json({ error: 'Failed to generate upload token' }, { status: 502 });
  }

  const keyData = await keyResponse.json();
  const tempJwt = keyData.JWT;

  if (!tempJwt) {
    logUpload({ status: 'failed', route: 'signed-url', ip, error: 'Pinata key response missing JWT' });
    return NextResponse.json({ error: 'Failed to generate upload token' }, { status: 502 });
  }

  logUpload({ status: 'success', route: 'signed-url', ip });
  return NextResponse.json({ jwt: tempJwt });
}
