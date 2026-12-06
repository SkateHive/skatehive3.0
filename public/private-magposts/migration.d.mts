type Rpc = (method: string, params: unknown) => Promise<any>;
export type MigrationRow = { permlink: string; title: string; locked: boolean };
export type Audience = "memo" | "password" | "followers";
export function listMigrationPosts(
  author: string,
  rpc: Rpc,
  progress: (count: number) => void,
  snapsOnly?: boolean,
): Promise<MigrationRow[]>;
export function listFollowers(author: string, rpc: Rpc): Promise<string[]>;
export function recipientKeys(
  author: string,
  approved: string[],
  rpc: Rpc,
): Promise<Map<string, string>>;
export function loadMigrationPost(
  author: string,
  permlink: string,
  rpc: Rpc,
): Promise<import("@hiveio/dhive").Discussion>;
export function migrateOne(args: {
  author: string;
  permlink: string;
  mode: Audience;
  password: string;
  keys: Map<string, string>;
  rpc: Rpc;
  dhive: typeof import("@hiveio/dhive");
  previousBlock: number;
  pendingOnly?: boolean;
  assertActive: () => void;
}): Promise<number>;
