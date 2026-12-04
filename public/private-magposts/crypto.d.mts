export const LOCKED_IMAGE: string;
export const PREFIX: string;
export type PrivatePayload = { title: string; body: string; metadata: Record<string, unknown> };
export function isPrivatePost(metadata: unknown): boolean;
export function openPost(author: string, body: string, metadata: unknown): Promise<PrivatePayload>;
export function sealPost(author: string, payload: PrivatePayload, parentPermlink: string): Promise<{title:string; body:string; json_metadata:string}>;
