import { toOwnIpfsGateway } from "@/lib/utils/ipfsGateway";
import { hasPrivateContent } from "@/lib/hive/privatePostPreview";
import { LOCKED_IMAGE } from "@/lib/hive/privatePost";
import PostPage from "@/components/blog/PostPage";
import { getPostContent } from "@/lib/hive/server-content";
import { cleanUsername } from "@/lib/utils/cleanUsername";
import { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { APP_CONFIG } from "@/config/app.config";
import { safeJsonLdStringify } from "@/lib/utils/safeJsonLd";
import { buildMiniAppEmbed } from "@/lib/utils/metadata";

// ISR: cache rendered HTML for a day. The body of a Hive post is
// immutable after publish; votes/comments load client-side so staleness
// doesn't hide engagement. Previously the route was forced dynamic by
// `headers()` in generateMetadata, causing every request to hit a
// serverless function (~70/hr).
//
// `generateStaticParams` returning [] is required to opt the route
// into static/ISR mode in Next 15 — `revalidate` alone is ignored on
// parameterized routes without it. We don't want to prerender any
// posts at build time (impossibly many), so we return [] and let
// every URL ISR on first visit.
//
// Must be a literal — Next statically parses this segment config and rejects
// imported constants. CONTENT tier = 1 day; see config/revalidate.ts.
export const revalidate = 86400;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

// Known profile tab slugs that bots/crawlers mistakenly request as
// /post/{user}/{tab} instead of /user/{user}/{tab}.
// Intercepting them avoids a Hive RPC call that always fails with
// "Invalid parameters" and pollutes error logs.
const PROFILE_TAB_SLUGS = new Set([
  "blog", "posts", "comments", "replies", "wallet",
  "settings", "followers", "following", "communities",
  "engine", "notifications", "snaps",
]);
const INVALID_POST_PERMLINKS = new Set(["null", "undefined"]);

// Constants
const DOMAIN_URL = APP_CONFIG.BASE_URL;
const FALLBACK_IMAGE = `${APP_CONFIG.BASE_URL}/ogimage.png`;

// Function to safely parse JSON metadata that might be double-encoded
function parseJsonMetadata(
  jsonMetadata: any,
): { image?: string[]; images?: string[]; thumbnail?: string[] } | null {
  if (!jsonMetadata) return null;

  try {
    let parsed = jsonMetadata;

    // If it's a string, try to parse it
    if (typeof jsonMetadata === "string") {
      parsed = JSON.parse(jsonMetadata);
    }

    // If the result is still a string (double-encoded), parse again
    if (typeof parsed === "string") {
      parsed = JSON.parse(parsed);
    }

    // Return the parsed object if it has the expected structure
    if (parsed && typeof parsed === "object") {
      return {
        image: Array.isArray(parsed.image) ? parsed.image : undefined,
        images: Array.isArray(parsed.images) ? parsed.images : undefined,
        thumbnail: Array.isArray(parsed.thumbnail)
          ? parsed.thumbnail
          : undefined,
      };
    }
  } catch (error) {
    console.warn("Failed to parse json_metadata:", error);
  }

  return null;
}

// Function to clean markdown and HTML syntax from text
function cleanTextForDescription(text: string): string {
  if (!text) return "";

  let cleaned = text;

  // Remove HTML tags
  cleaned = cleaned.replace(/<[^>]*>/g, "");

  // Remove markdown syntax
  cleaned = cleaned
    // Remove headers (# ## ### etc.)
    .replace(/^#{1,6}\s+/gm, "")
    // Remove bold/italic (**text** *text* __text__ _text_)
    .replace(/\*{1,2}([^*]+)\*{1,2}/g, "$1")
    .replace(/_{1,2}([^_]+)_{1,2}/g, "$1")
    // Remove strikethrough (~~text~~)
    .replace(/~~([^~]+)~~/g, "$1")
    // Remove inline code (`code`)
    .replace(/`([^`]+)`/g, "$1")
    // Remove code blocks (```code```)
    .replace(/```[\s\S]*?```/g, "")
    // Remove images ![alt](url)
    .replace(/!\[.*?\]\([^)]*\)/g, "")
    // Remove links [text](url) but keep the text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    // Remove reference-style links [text][ref]
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    // Remove horizontal rules (--- or ***)
    .replace(/^[-*]{3,}$/gm, "")
    // Remove blockquotes (> text)
    .replace(/^>\s*/gm, "")
    // Remove list markers (- * + 1.)
    .replace(/^[\s]*[-*+]\s+/gm, "")
    .replace(/^[\s]*\d+\.\s+/gm, "")
    // Remove extra whitespace and newlines
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\s{2,}/g, " ")
    .trim();

  return cleaned;
}

// Video URL extraction for VideoObject schema
const IPFS_GATEWAYS = [
  "ipfs.skatehive.app",
  "gateway.pinata.cloud",
  "ipfs.io",
  "cloudflare-ipfs.com",
];

const VIDEO_CONTENT_TYPES = ["video/mp4", "video/webm", "video/quicktime", "video/x-msvideo"];

/**
 * HEAD-request an IPFS URL to check if it's actually a video.
 * Pinata IPFS links have no file extension, so Content-Type is the
 * only reliable signal. Returns the URL if it's a video, null otherwise.
 */
async function probeIpfsContentType(url: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(url, {
      method: "HEAD",
      signal: controller.signal,
      next: { revalidate: 3600 },
    });
    clearTimeout(timeout);
    const ct = res.headers.get("content-type") || "";
    if (VIDEO_CONTENT_TYPES.some((t) => ct.startsWith(t))) {
      return url;
    }
  } catch {
    // Timeout or network error — skip this URL
  }
  return null;
}

/**
 * Find the first video URL in a post body.
 * For URLs with clear extensions or known platforms (YouTube, 3Speak)
 * we return immediately. For extensionless IPFS URLs we do a HEAD
 * request to check Content-Type.
 */
async function extractFirstVideoUrl(rawBody: string): Promise<string | null> {
  if (!rawBody) return null;
  const body = toOwnIpfsGateway(rawBody);

  // 1. Direct video links with extension: ![desc](url.mp4)
  const mdVideo = body.match(
    /!\[.*?\]\((https?:\/\/[^\s)]+?\.(mp4|webm|mov))\)/i,
  );
  if (mdVideo) return mdVideo[1];

  // 2. iframe src with IPFS and extension
  const iframeExtMatch = body.match(
    /<iframe[^>]*src=["'](https?:\/\/[^"']+\.(mp4|webm|mov))["'][^>]*>/i,
  );
  if (iframeExtMatch) return iframeExtMatch[1];

  // 3. YouTube (always video)
  const ytMatch = body.match(
    /https?:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
  );
  if (ytMatch) return `https://www.youtube.com/watch?v=${ytMatch[1]}`;

  // 4. 3Speak (always video)
  const threeSpeakMatch = body.match(
    /https?:\/\/3speak\.tv\/watch\?v=([\w\-/]+)/,
  );
  if (threeSpeakMatch)
    return `https://3speak.tv/watch?v=${threeSpeakMatch[1]}`;

  // 5. Extensionless IPFS links — need HEAD request to verify content type
  //    Collect candidate URLs, probe at most 3 to keep latency low
  const ipfsCandidates: string[] = [];
  for (const gw of IPFS_GATEWAYS) {
    const escaped = gw.replace(/\./g, "\\.");
    // Markdown image links
    const mdPattern = new RegExp(
      `!\\[.*?\\]\\((https://${escaped}/ipfs/[\\w-]+)\\)`,
      "gi",
    );
    let m;
    while ((m = mdPattern.exec(body)) !== null) {
      // Skip if URL has an image extension (it's a photo, not a video)
      if (/\.(jpg|jpeg|png|gif|webp|svg|bmp)$/i.test(m[1])) continue;
      // Skip if already has a video extension (handled in step 1)
      if (/\.(mp4|webm|mov)$/i.test(m[1])) continue;
      ipfsCandidates.push(m[1]);
    }
    // iframe links
    const iframePattern = new RegExp(
      `<iframe[^>]*src=["'](https://${escaped}/ipfs/[\\w-]+)["']`,
      "gi",
    );
    while ((m = iframePattern.exec(body)) !== null) {
      if (/\.(jpg|jpeg|png|gif|webp|svg|bmp)$/i.test(m[1])) continue;
      ipfsCandidates.push(m[1]);
    }
  }

  // Probe only the first candidate. This is a best-effort SEO enrichment
  // (VideoObject schema) that runs on every cold render, so we keep its
  // worst-case wall-time bounded to a single short HEAD request rather than
  // up to three.
  const toProbe = ipfsCandidates.slice(0, 1);
  if (toProbe.length > 0) {
    const results = await Promise.all(toProbe.map(probeIpfsContentType));
    const found = results.find((r) => r !== null);
    if (found) return found;
  }

  return null;
}

function isIpfsVideoUrl(url: string): boolean {
  return IPFS_GATEWAYS.some((gw) => url.includes(gw));
}

// Check for object permlinks only
function validatePermlink(permlink: any, source: string) {
  if (
    typeof permlink === "object" ||
    (typeof permlink === "string" && permlink.includes("[object"))
  ) {
    console.error(`🚨 OBJECT PERMLINK in ${source}:`, {
      permlink,
      type: typeof permlink,
      stack: new Error().stack?.split("\n").slice(2, 5).join("\n"),
    });
    throw new Error(`Invalid permlink: ${String(permlink)}`);
  }
}

function isInvalidPostPermlink(permlink: string): boolean {
  return INVALID_POST_PERMLINKS.has(permlink.toLowerCase());
}

// Handle profile-tab redirects, then fetch the post.
//
// The actual RPC goes through `getPostContent`, which is wrapped in
// React `cache()` — so `generateMetadata()` and the page body below share
// a SINGLE network round-trip per request instead of two. Returns null on
// any miss (invalid permlink, node error, not found) so callers branch
// without try/catch. `redirect()` still throws NEXT_REDIRECT, which the
// framework handles.
async function loadPost(user: string, permlink: string) {
  validatePermlink(permlink, "loadPost");

  // Redirect profile-tab slugs to the correct /user route
  if (PROFILE_TAB_SLUGS.has(permlink.toLowerCase())) {
    const cleanUser = user.startsWith("@") ? user.slice(1) : user;
    redirect(`/user/${cleanUser}/${permlink.toLowerCase()}`);
  }

  if (isInvalidPostPermlink(permlink)) {
    notFound();
  }

  return getPostContent(user, permlink);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ author: string; permlink: string }>;
}): Promise<Metadata> {
  const { author, permlink } = await params;

  validatePermlink(permlink, "generateMetadata");

  if (typeof permlink === "string" && isInvalidPostPermlink(permlink)) {
    return {
      title: "Post | Skatehive",
      description: "View this post on Skatehive.",
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  // Quick validation to catch object permlinks
  if (typeof permlink !== "string") {
    console.error("generateMetadata: permlink is not a string:", {
      author,
      permlink,
    });
    return {
      title: "Post | Skatehive",
      description: "View this post on Skatehive.",
    };
  }

  try {
    const decodedAuthor = decodeURIComponent(author);
    const post = await loadPost(decodedAuthor, permlink);
    if (!post) {
      return {
        title: "Post | Skatehive",
        description: "View this post on Skatehive.",
      };
    }
    const cleanedAuthor = cleanUsername(post.author);
    if (hasPrivateContent(post)) {
      const url = `${DOMAIN_URL}/post/${cleanedAuthor}/${permlink}`;
      return {
        title: post.title,
        description: post.body,
        alternates: { canonical: url },
        openGraph: { title: post.title, description: post.body, url, images: [LOCKED_IMAGE] },
        twitter: { card: "summary_large_image", title: post.title, description: post.body, images: [LOCKED_IMAGE] },
      };
    }
    let title = post.title || "Skatehive Snap";

    // SEO enhancement: enrich titles for trick/gif posts
    const lowerTitle = title.toLowerCase();
    const lowerPermlink = permlink.toLowerCase();
    const isTrickPost = /\b(kickflip|ollie|shove|heelflip|treflip|varial|hardflip|impossible|nollie|fakie|switch|boardslide|noseslide|tailslide|grind|manual)\b/i.test(title + " " + permlink);
    const isGifPost = lowerTitle.includes("gif") || lowerPermlink.includes("gif");

    if (isGifPost && !lowerTitle.includes("how to") && !lowerTitle.includes("skateboard")) {
      // Add "Skateboard" keyword for GIF posts
      title = `${title} — Skateboard Trick GIF`;
    } else if (isTrickPost && !lowerTitle.includes("how to")) {
      // Add "How to" context for trick posts without it
      title = `${title} — Skateboarding Trick`;
    }

    // Clean the post body of markdown and HTML syntax before creating description
    const cleanedBody = cleanTextForDescription(post.body || "");
    const description = cleanedBody
      ? `${cleanedBody.slice(0, 155).replace(/\s+\S*$/, '')}...`
      : `Skateboarding post by @${cleanedAuthor} on Skatehive - the decentralized skate community.`;

    // Extract images from markdown using regex (similar to old approach)
    const images = post.body ? post.body.match(/!\[.*?\]\((.*?)\)/g) : [];
    const imageUrls = images
      ? images.map((img: string) => {
          const match = img.match(/\((.*?)\)/);
          return match ? match[1] : "";
        })
      : [];

    // Parse JSON metadata for additional images
    const parsedMetadata = parseJsonMetadata(post.json_metadata);

    // Get banner image with priority: json_metadata.thumbnail, json_metadata.image, markdown images, fallback
    let bannerImage = FALLBACK_IMAGE;
    if (parsedMetadata?.thumbnail && parsedMetadata.thumbnail[0]) {
      bannerImage = parsedMetadata.thumbnail[0];
    } else if (parsedMetadata?.image && parsedMetadata.image[0]) {
      bannerImage = parsedMetadata.image[0];
    } else if (parsedMetadata?.images && parsedMetadata.images[0]) {
      bannerImage = parsedMetadata.images[0];
    } else if (imageUrls[0]) {
      bannerImage = imageUrls[0];
    }
    bannerImage = toOwnIpfsGateway(bannerImage);

    // Always point OG images to the canonical domain. Previously this
    // used a `headers()`-derived host so preview deploys could serve
    // their own OG, but that forced the entire route into dynamic SSR.
    const postUrl = `${DOMAIN_URL}/post/${cleanedAuthor}/${permlink}`;
    const ogImage = `${DOMAIN_URL}/api/og/post/${cleanedAuthor}/${permlink}`;
    const frameOgImage = `${DOMAIN_URL}/api/og/post/${cleanedAuthor}/${permlink}?format=frame`;

    // Extract keywords from post tags
    const postTags: string[] = [];
    if (parsedMetadata) {
      const meta = post.json_metadata;
      const parsed = typeof meta === 'string' ? JSON.parse(meta) : meta;
      if (Array.isArray(parsed?.tags)) {
        postTags.push(...parsed.tags.filter((t: any) => typeof t === 'string' && t.length > 1).slice(0, 10));
      }
    }
    const keywords = [...new Set([...postTags, 'skateboarding', 'skatehive', cleanedAuthor])];

    return {
      title: title,
      description: description,
      authors: [{ name: cleanedAuthor }],
      applicationName: "Skatehive",
      keywords,
      alternates: {
        canonical: postUrl,
      },
      openGraph: {
        title: title,
        description: description,
        url: postUrl,
        images: [
          {
            url: ogImage,
            width: 1200,
            height: 630,
            alt: title,
          },
        ],
        siteName: "Skatehive",
        type: "article",
        publishedTime: post.created
          ? new Date(post.created + "Z").toISOString()
          : undefined,
        modifiedTime: post.last_update
          ? new Date(post.last_update + "Z").toISOString()
          : undefined,
        authors: [cleanedAuthor],
      },
      twitter: {
        card: "summary_large_image",
        title: title,
        description: description,
        images: ogImage,
        site: "@skatehive",
        creator: `@${cleanedAuthor}`,
      },
      other: buildMiniAppEmbed({
        imageUrl: frameOgImage,
        buttonTitle: "Open post",
        url: postUrl,
       splashImageUrl: `${DOMAIN_URL}/icon-512x512.png`,
       splashBackgroundColor: "#000000",
      }),
    };
  } catch (error) {
    // `redirect()` throws a NEXT_REDIRECT signal that the framework
    // needs to handle. Swallowing it leaves the user on a broken page
    // and floods prod logs with false-positive errors.
    if ((error as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) {
      throw error;
    }
    console.error("Error generating post metadata:", error);
    return {
      title: "Post | Skatehive",
      description: "View this post on Skatehive.",
    };
  }
}

export default async function PostPageRoute({
  params,
}: {
  params: Promise<{ author: string; permlink: string }>;
}) {
  const { author, permlink } = await params;

  validatePermlink(permlink, "PostPageRoute");

  // Log any problematic permlinks for debugging
  if (
    typeof permlink !== "string" ||
    permlink.includes("[object") ||
    permlink.includes("%5B")
  ) {
    console.error("PostPageRoute: problematic permlink detected:", {
      author,
      permlink,
      permlinkType: typeof permlink,
    });

    // Return a safe error page instead of trying to process invalid permlink
    return (
      <div style={{ padding: "20px", textAlign: "center" }}>
        <h1>Invalid Post URL</h1>
        <p>The post URL contains invalid parameters.</p>
      </div>
    );
  }

  const decodedAuthor = decodeURIComponent(author);
  const decodedPermlink = decodeURIComponent(permlink);
  const cleanedAuthor = cleanUsername(decodedAuthor);

  // One cached page per post: /post/@Author/x and /post/author/x were separate
  // ISR entries. Outside any try/catch so the redirect isn't swallowed.
  if (!cleanedAuthor) notFound();
  if (decodedAuthor !== cleanedAuthor) {
    permanentRedirect(`/post/${encodeURIComponent(cleanedAuthor)}/${permlink}`);
  }

  if (isInvalidPostPermlink(decodedPermlink)) {
    notFound();
  }

  // Build JSON-LD structured data + SSR content for SEO
  let breadcrumbJsonLd: Record<string, unknown> | null = null;
  let articleJsonLd: Record<string, unknown> | null = null;
  let videoJsonLd: Record<string, unknown> | null = null;
  let howToJsonLd: Record<string, unknown> | null = null;
  let ssrTitle = "";
  let ssrDescription = "";
  let ssrAuthor = "";
  let initialPost: Awaited<ReturnType<typeof loadPost>> = null;
  try {
    const post = await loadPost(decodedAuthor, decodedPermlink);
    if (!post) {
      // No post found — skip JSON-LD; the PostPage client renders its own
      // error state. The catch below swallows this (rethrowing only redirects).
      throw new Error("post-not-found");
    }
    // Private posts are decrypted on the client, so they still load there.
    if (!hasPrivateContent(post)) initialPost = post;
    const cleanedBody = cleanTextForDescription(post.body || "");
    const parsedMetadata = parseJsonMetadata(post.json_metadata);
    let bannerImage = FALLBACK_IMAGE;
    if (parsedMetadata?.thumbnail?.[0])
      bannerImage = parsedMetadata.thumbnail[0];
    else if (parsedMetadata?.image?.[0]) bannerImage = parsedMetadata.image[0];
    else if (parsedMetadata?.images?.[0])
      bannerImage = parsedMetadata.images[0];
    bannerImage = toOwnIpfsGateway(bannerImage);

    const postUrl = `${DOMAIN_URL}/post/${cleanedAuthor}/${decodedPermlink}`;
    const publishedIso = post.created
      ? new Date(post.created + "Z").toISOString()
      : undefined;

    breadcrumbJsonLd = {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Home",
          item: DOMAIN_URL,
        },
        {
          "@type": "ListItem",
          position: 2,
          name: "Blog",
          item: `${DOMAIN_URL}/blog`,
        },
        {
          "@type": "ListItem",
          position: 3,
          name: post.title || "Post",
          item: postUrl,
        },
      ],
    };

    articleJsonLd = {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: post.title || "Skatehive Post",
      description: cleanedBody.slice(0, 160),
      image: bannerImage,
      author: {
        "@type": "Person",
        name: cleanedAuthor,
        url: `${DOMAIN_URL}/user/${cleanedAuthor}`,
      },
      publisher: {
        "@type": "Organization",
        name: "Skatehive",
        logo: {
          "@type": "ImageObject",
          url: `${DOMAIN_URL}/SKATE_HIVE_VECTOR_FIN.svg`,
        },
      },
      url: postUrl,
      datePublished: publishedIso,
      dateModified: post.last_update
        ? new Date(post.last_update + "Z").toISOString()
        : undefined,
      mainEntityOfPage: {
        "@type": "WebPage",
        "@id": postUrl,
      },
    };

    // SSR content for Google (post body text visible in initial HTML)
    ssrTitle = post.title || "";
    ssrDescription = cleanedBody.slice(0, 1000);
    ssrAuthor = cleanedAuthor;

    // Build VideoObject schema if the post contains a video
    const videoUrl = await extractFirstVideoUrl(post.body || "");
    if (videoUrl) {
      videoJsonLd = {
        "@context": "https://schema.org",
        "@type": "VideoObject",
        name: post.title || "Skatehive Video",
        description: cleanedBody.slice(0, 160) || "Skateboarding video on Skatehive",
        thumbnailUrl: bannerImage,
        uploadDate: publishedIso,
        contentUrl: isIpfsVideoUrl(videoUrl) ? videoUrl : undefined,
        embedUrl: !isIpfsVideoUrl(videoUrl) ? videoUrl : undefined,
        publisher: {
          "@type": "Organization",
          name: "Skatehive",
          logo: {
            "@type": "ImageObject",
            url: `${DOMAIN_URL}/SKATE_HIVE_VECTOR_FIN.svg`,
          },
        },
      };
    }

    // Build HowTo schema if the post is a tutorial ("how to" in title)
    const isHowTo = /how\s*to/i.test(post.title || "");
    if (isHowTo && post.body) {
      // Extract steps from markdown (look for numbered lists or headers)
      const steps: Array<{ name: string; text: string }> = [];
      const lines = post.body.split("\n");
      let stepCounter = 0;
      
      for (const line of lines) {
        // Numbered list pattern: "1. Step name" or "1) Step name"
        const numberedMatch = line.match(/^\s*\d+[\.)]\s+(.+)$/);
        if (numberedMatch) {
          stepCounter++;
          steps.push({
            name: `Step ${stepCounter}`,
            text: numberedMatch[1].trim(),
          });
          if (steps.length >= 10) break; // limit to 10 steps
        }
        // Or markdown headers: "## Step X: Do this"
        const headerMatch = line.match(/^#{2,3}\s+(.+)$/);
        if (headerMatch && /step/i.test(headerMatch[1])) {
          stepCounter++;
          steps.push({
            name: headerMatch[1].trim(),
            text: headerMatch[1].trim(),
          });
          if (steps.length >= 10) break;
        }
      }

      // Only add HowTo if we found at least 2 steps
      if (steps.length >= 2) {
        howToJsonLd = {
          "@context": "https://schema.org",
          "@type": "HowTo",
          name: post.title || "Skateboarding Tutorial",
          description: cleanedBody.slice(0, 160) || "Learn how to skateboard",
          image: bannerImage,
          step: steps.map((step) => ({
            "@type": "HowToStep",
            name: step.name,
            text: step.text,
          })),
        };
      }
    }
  } catch (error) {
    // Same as above — let NEXT_REDIRECT signals propagate so the
    // framework can perform the redirect; only swallow real errors.
    if ((error as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) {
      throw error;
    }
    // Silently fail - page will still render without JSON-LD
  }

  return (
    <>
      {breadcrumbJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbJsonLd) }}
        />
      )}
      {articleJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(articleJsonLd) }}
        />
      )}
      {videoJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(videoJsonLd) }}
        />
      )}
      {howToJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(howToJsonLd) }}
        />
      )}
      {/* SSR content block — visible to Google crawler in initial HTML.
          Hidden visually once client hydrates (PostPage renders on top). */}
      {ssrDescription && (
        <div
          data-ssr-seo="true"
          style={{
            position: "absolute",
            width: "1px",
            height: "1px",
            padding: 0,
            margin: "-1px",
            overflow: "hidden",
            clip: "rect(0, 0, 0, 0)",
            whiteSpace: "nowrap",
            borderWidth: 0,
          }}
        >
          <h1>{ssrTitle}</h1>
          <p>By {ssrAuthor} on Skatehive</p>
          <p>{ssrDescription}</p>
        </div>
      )}
      <PostPage
        author={cleanedAuthor}
        permlink={decodedPermlink}
        initialPost={initialPost ?? undefined}
      />
    </>
  );
}
