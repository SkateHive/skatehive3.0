/**
 * Hive RPC nodes, in failover order. Same list as the mobile app (mobileapp#127).
 * Checked 2026-12-04: anyx.io, hive-api.arcange.eu and hive-api.3speak.tv time
 * out, rpc.ecency.com no longer resolves, and api.deathwing.me answers 500 on
 * large calls (e.g. big snap containers), so it goes last. All of these allow
 * browser CORS requests.
 */
export const HIVE_NODES = [
  "https://api.hive.blog",
  "https://api.syncad.com",
  "https://techcoderx.com",
  "https://rpc.mahdiyari.info",
  "https://api.openhive.network",
  "https://api.deathwing.me",
];
