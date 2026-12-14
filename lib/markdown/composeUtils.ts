import { extractImageUrls } from "@/lib/utils/extractImageUrls";

import { APP_CONFIG } from "@/config/app.config";
import { groupIdForMimeType } from "@/lib/pinata/groups";
import { PINATA_API_URL } from '@/lib/pinata/api';

// Helper function to get file extension from MIME type
const getExtensionFromMimeType = (mimeType: string): string => {
    const mimeToExt: { [key: string]: string } = {
        'image/jpeg': 'jpg',
        'image/jpg': 'jpg',
        'image/png': 'png',
        'image/gif': 'gif',
        'image/webp': 'webp',
        'image/svg+xml': 'svg',
        'image/bmp': 'bmp'
    };
    return mimeToExt[mimeType] || 'jpg';
};

// Helper function to get file extension from filename
const getExtensionFromFilename = (filename: string): string => {
    const match = filename.match(/\.([^.]+)$/);
    return match ? match[1].toLowerCase() : 'jpg';
};

export const ensureImageFilename = (url: string, mimeType?: string, filename?: string): string => {
    // If URL already has a filename parameter, return as is
    if (url.includes("?filename=")) {
        return url;
    }
    
    // Determine the file extension
    let extension = 'jpg'; // default
    if (mimeType) {
        extension = getExtensionFromMimeType(mimeType);
    } else if (filename) {
        extension = getExtensionFromFilename(filename);
    } else if (url.match(/\.(gif|jpg|jpeg|png|webp|svg|bmp)($|\?)/i)) {
        // Extract from URL if it already has an extension
        const match = url.match(/\.(gif|jpg|jpeg|png|webp|svg|bmp)($|\?)/i);
        if (match) {
            extension = match[1].toLowerCase();
            if (extension === 'jpeg') extension = 'jpg';
        }
    }
    
    // Add filename parameter to URL
    const separator = url.includes("?") ? "&" : "?";
    return url + separator + `filename=skatehive.${extension}`;
};

// Keep the old function for backward compatibility
export const ensureGifFilename = (url: string): string => {
    return ensureImageFilename(url, 'image/gif');
};

export const generatePermlink = (title: string): string => {
    return title
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-") // replace invalid chars with dash
        .replace(/^-+|-+$/g, "") // trim leading/trailing dashes
        .slice(0, 255); // max length for Hive permlink
};

/**
 * Generate iframe HTML for a video from IPFS URL with SEO metadata
 * Extracts the IPFS hash and creates a properly formatted iframe with Schema.org VideoObject
 */
export const generateVideoIframeMarkdown = (url: string, title?: string): string => {
    // Extract video ID from IPFS URL
    const hashMatch = url.match(/\/ipfs\/([\w-]+)/);
    const videoId = hashMatch ? hashMatch[1] : null;
    
    // SEO title for the iframe. Never block with a window.prompt — callers
    // pass a meaningful title (e.g. derived from the post text); otherwise we
    // fall back to a sensible default.
    const videoTitle = title || 'Skatehive skateboarding video';
    
    const videoUrl = videoId 
        ? `https://${APP_CONFIG.IPFS_GATEWAY}/ipfs/${videoId}` 
        : url;
    
    // Create iframe HTML (Schema.org VideoObject metadata is handled via JSON-LD in PostPage)
    return `
<iframe src="${videoUrl}" 
    title="${videoTitle}"
    width="100%" 
    height="400"
    frameborder="0"
    loading="lazy"
    allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
    allowfullscreen>
</iframe>
`;
};

export const insertAtCursor = (
    content: string,
    markdown: string,
    setMarkdown: (value: string) => void
) => {
    const textarea = document.querySelector(
        "#markdown-textarea"
    ) as HTMLTextAreaElement;
    if (textarea) {
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const before = markdown.substring(0, start);
        const after = markdown.substring(end);
        const newMarkdown = `${before}${content}${after}`;
        setMarkdown(newMarkdown);
        // Reset cursor position after React re-render
        setTimeout(() => {
            textarea.focus();
            const newPosition = start + content.length;
            textarea.setSelectionRange(newPosition, newPosition);
        }, 0);
    } else {
        // Fallback: just append to the end
        console.warn("Textarea not found, appending to end");
        setMarkdown(markdown + content);
    }
};

export const prepareImageArray = (
    markdown: string,
    selectedThumbnail: string | null
): string[] => {
    const allImages = extractImageUrls(markdown);
    let imageArray: string[] = [];

    if (selectedThumbnail) {
        imageArray = [
            ensureImageFilename(selectedThumbnail),
            ...allImages
                .filter((url) => url !== selectedThumbnail)
                .map((url) => ensureImageFilename(url)),
        ];
    } else {
        imageArray = allImages.map((url) => ensureImageFilename(url));
    }

    return imageArray;
};

export const uploadToIpfs = async (
    blob: Blob,
    fileName: string
): Promise<string> => {
    const formData = new FormData();
    formData.append("file", blob, fileName);

    // Add Pinata metadata for better file management
    const mimeType = blob.type || 'application/octet-stream';
    const fileType = mimeType.startsWith('image/') ? 'image' :
                     mimeType.startsWith('video/') ? 'video' : 'file';
    const groupId = groupIdForMimeType(mimeType);

    const pinataMetadata = {
        name: fileName,
        keyvalues: {
            source: 'webapp',
            app: 'skatehive',
            type: fileType,
            fileType: mimeType,
            uploadDate: new Date().toISOString(),
            size: blob.size.toString(),
        }
    };

    formData.append("pinataMetadata", JSON.stringify(pinataMetadata));

    // Add Pinata options for better CDN performance
    const pinataOptions = {
        cidVersion: 1,
        ...(groupId && { groupId }),
    };

    formData.append("pinataOptions", JSON.stringify(pinataOptions));

    // For files over 4MB, upload directly to Pinata to bypass Vercel's body size limit
    const VERCEL_BODY_LIMIT = 4 * 1024 * 1024; // 4MB
    if (blob.size > VERCEL_BODY_LIMIT) {
        return uploadToIpfsDirect(blob, fileName, pinataMetadata, pinataOptions);
    }

    const response = await fetch("/api/pinata", {
        method: "POST",
        body: formData,
    });

    if (!response.ok) {
        // If proxy fails with 413, try direct upload as fallback
        if (response.status === 413) {
            return uploadToIpfsDirect(blob, fileName, pinataMetadata, pinataOptions);
        }
        throw new Error("Failed to upload file to IPFS");
    }

    const result = await response.json();
    const ipfsUrl = `https://${APP_CONFIG.IPFS_GATEWAY}/ipfs/${result.IpfsHash}`;

    // Automatically add file extension to the IPFS URL
    return ensureImageFilename(ipfsUrl, blob.type, fileName);
};

/**
 * Upload directly to Pinata, bypassing our API proxy.
 * Gets a temporary JWT from our server, then uploads directly to Pinata's API.
 */
const uploadToIpfsDirect = async (
    blob: Blob,
    fileName: string,
    pinataMetadata: { name: string; keyvalues: Record<string, string> },
    pinataOptions: { cidVersion: number; groupId?: string }
): Promise<string> => {
    // Get a temporary JWT for direct upload
    const keyRes = await fetch('/api/pinata/signed-url');
    if (!keyRes.ok) {
        throw new Error('Failed to get upload credentials');
    }
    const { jwt } = await keyRes.json();
    if (!jwt) {
        throw new Error('No upload credentials returned');
    }

    // Upload directly to Pinata (no Vercel body limit)
    const formData = new FormData();
    formData.append('file', blob, fileName);
    formData.append('pinataMetadata', JSON.stringify(pinataMetadata));
    formData.append('pinataOptions', JSON.stringify(pinataOptions));

    const response = await fetch(`${PINATA_API_URL}/pinning/pinFileToIPFS`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}` },
        body: formData,
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Direct IPFS upload failed (${response.status}): ${errorText}`);
    }

    const result = await response.json();
    const ipfsUrl = `https://${APP_CONFIG.IPFS_GATEWAY}/ipfs/${result.IpfsHash}`;
    return ensureImageFilename(ipfsUrl, blob.type, fileName);
};

// Deprecated name kept for backward compatibility
export const uploadToIPFS = uploadToIpfs;
