/**
 * Base URL of the pinning API (Pinata-compatible: pinFileToIPFS, pinJSONToIPFS,
 * data/pinList, users/generateApiKey).
 *
 * Defaults to Pinata. Set NEXT_PUBLIC_PINATA_API_URL=https://pin.skatehive.app to
 * pin on Skatehive's own IPFS node. NEXT_PUBLIC_ because the browser uploads
 * directly (signed-url flow); the same value is used server-side.
 *
 * Pinata-only v3 features (hot swaps, gateway analytics, groups setup) keep
 * calling api.pinata.cloud directly until the self-hosted service has them.
 */
export const PINATA_API_URL = (
  process.env.NEXT_PUBLIC_PINATA_API_URL || 'https://api.pinata.cloud'
).replace(/\/+$/, '');

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export const IS_PINATA_CLOUD = /(^|\.)pinata\.cloud$/.test(hostOf(PINATA_API_URL));
