import { APP_CONFIG } from "@/config/app.config";
import { uploadToIpfsSmart } from "@/lib/utils/ipfsUpload";

export interface PrivatePostImage {
  cid: string;
  key: string;
  iv: string;
  mime: string;
}

const cidPattern = /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{20,120})$/;
const imageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
export const PRIVATE_IMAGE_ACCEPT = Array.from(imageTypes).join(",");

function base64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes));
}

function bytesFromBase64(value: string) {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}

export function readPrivatePostImages(metadata: unknown): PrivatePostImage[] {
  if (!metadata || typeof metadata !== "object" || !("private_images" in metadata)) return [];
  const images = metadata.private_images;
  if (!Array.isArray(images)) return [];
  return images.filter((image): image is PrivatePostImage =>
    image && typeof image === "object" &&
    typeof image.cid === "string" && cidPattern.test(image.cid) &&
    typeof image.mime === "string" && imageTypes.has(image.mime) &&
    typeof image.key === "string" && /^[A-Za-z0-9+/]{43}=$/.test(image.key) &&
    typeof image.iv === "string" && /^[A-Za-z0-9+/]{16}$/.test(image.iv)
  );
}

export async function uploadPrivatePostImage(file: File): Promise<PrivatePostImage> {
  if (!imageTypes.has(file.type)) throw new Error("Choose a JPEG, PNG, WebP, GIF or AVIF photo.");
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, await file.arrayBuffer());
  const blob = new Blob([encrypted], { type: "application/octet-stream" });
  const { IpfsHash: cid } = await uploadToIpfsSmart(blob, { fileName: "attachment.bin" });
  if (!cidPattern.test(cid)) throw new Error("The image upload returned an invalid content ID.");
  return { cid, key: base64(new Uint8Array(await crypto.subtle.exportKey("raw", key))), iv: base64(iv), mime: file.type };
}

export async function decryptPostImage(image: PrivatePostImage): Promise<Blob> {
  if (!readPrivatePostImages({ private_images: [image] }).length) throw new Error("Invalid encrypted image.");
  const url = `https://${APP_CONFIG.IPFS_GATEWAY}/ipfs/${image.cid}`;
  const data = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
  if (!data.ok) throw new Error("Could not load encrypted image.");
  const key = await crypto.subtle.importKey("raw", bytesFromBase64(image.key), "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytesFromBase64(image.iv) }, key, await data.arrayBuffer());
  return new Blob([plaintext], { type: image.mime });
}
