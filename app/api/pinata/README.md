# Pinata Upload API - Edge Runtime

> **Infra note (Dec 2026):** "Pinata" in this route's name and env vars is historical. Uploads go to Skatehive's own Pinata-compatible pin service, pinsvc (`https://pin.skatehive.app`, set via `NEXT_PUBLIC_PINATA_API_URL`; the code falls back to `api.pinata.cloud` only if that is unset). `PINATA_JWT` holds a pinsvc client token, and files are served from `https://ipfs.skatehive.app`.

## Why Edge Runtime?

This API route uses **Edge Runtime** instead of Node.js Runtime to support large file uploads without hitting serverless payload limits (written when production ran on Vercel; production now runs on Skatehive's own server, and `dev.skatehive.app` is still on Vercel).

### Before (Node.js Runtime)
- ❌ **4.5 MB limit** on request body (Hobby/Pro plans)
- ❌ Files >4.5MB fail with **413 Request Entity Too Large**
- Memory-buffered FormData parsing

### After (Edge Runtime)
- ✅ **No payload size limit** (streaming upload)
- ✅ Supports files of any size (tested up to 500MB+)
- ✅ More efficient memory usage

## How it works

1. **Client** sends multipart/form-data with video file
2. **Edge Runtime** streams the FormData without buffering entire file in memory
3. **Pinning API** (pinsvc, Pinata-compatible) receives the stream and pins to Skatehive's IPFS node
4. **Response** returns IPFS hash to client

## Rate Limiting

- **10 uploads per hour** per IP address
- In-memory limiter (works in Edge Runtime)
- For multi-instance production: consider Redis-based limiter (Upstash)

## Environment Variables

```bash
PINATA_JWT=your_pinsvc_client_token                      # name kept from Pinata
NEXT_PUBLIC_PINATA_API_URL=https://pin.skatehive.app     # pinsvc base URL
```

## Security

- JWT is **never exposed** to client
- All uploads proxied through this API route
- Rate limiting prevents abuse

## Metadata

Each upload includes:
- `creator`: Hive username
- `fileType`: MIME type
- `uploadDate`: ISO timestamp
- `isMobile`: Boolean
- `userAgent`: Browser/device info
- `thumbnailUrl`: Optional thumbnail URL

## Testing

```bash
curl -X POST http://localhost:3000/api/pinata \
  -F "file=@video.mp4" \
  -F "creator=testuser"
```

## Related Files

- `lib/utils/videoUpload.ts` - Client-side upload logic
- `lib/utils/rate-limiter.ts` - Rate limiting implementation
