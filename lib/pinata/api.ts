/**
 * Base URL of the pinning API (Pinata-compatible: pinFileToIPFS, pinJSONToIPFS,
 * data/pinList, users/generateApiKey).
 *
 * Defaults to Skatehive's own IPFS node (https://pin.skatehive.app). Set
 * NEXT_PUBLIC_PINATA_API_URL to point elsewhere, e.g. https://api.pinata.cloud
 * for a fork on Pinata. NEXT_PUBLIC_ because the browser uploads directly
 * (signed-url flow); the same value is used server-side.
 *
 * Pinata-only v3 features (hot swaps, gateway analytics) only run when this
 * points at Pinata; see isPinataCloud(). Otherwise PINATA_JWT is a token for
 * our own service and must never be sent to api.pinata.cloud.
 */
const DEFAULT_PINNING_API = 'https://pin.skatehive.app';

export const PINATA_API_URL = (
  process.env.NEXT_PUBLIC_PINATA_API_URL || DEFAULT_PINNING_API
).replace(/\/+$/, '');

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export const IS_PINATA_CLOUD = /(^|\.)pinata\.cloud$/.test(hostOf(PINATA_API_URL));

/** Same as IS_PINATA_CLOUD, read at call time (for code and tests that set env late). */
export function isPinataCloud(): boolean {
  const url = process.env.NEXT_PUBLIC_PINATA_API_URL || DEFAULT_PINNING_API;
  return /(^|\.)pinata\.cloud$/.test(hostOf(url));
}
