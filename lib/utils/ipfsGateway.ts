import { APP_CONFIG } from "@/config/app.config";

/**
 * Old posts link files through Pinata's gateways (gateway.pinata.cloud and
 * <name>.mypinata.cloud). Every one of those files now lives on Skatehive's own
 * IPFS node, and the Pinata account is being closed, so those links are
 * rewritten to our gateway when rendered. Only the host changes: the CID, the
 * path after it and any query string are kept.
 */
const PINATA_GATEWAY_RE =
  /https?:\/\/(?:gateway\.pinata\.cloud|[a-z0-9-]+\.mypinata\.cloud)\/ipfs\//gi;

export function toOwnIpfsGateway<T extends string | null | undefined>(text: T): T {
  if (!text) return text;
  return text.replace(
    PINATA_GATEWAY_RE,
    `https://${APP_CONFIG.IPFS_GATEWAY}/ipfs/`
  ) as T;
}
