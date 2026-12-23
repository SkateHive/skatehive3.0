import { Metadata } from "next";
import { APP_CONFIG, HIVE_CONFIG } from "@/config/app.config";
import { notFound, permanentRedirect } from "next/navigation";
import { getRankedPostsByTag } from "@/lib/hive/server-content";
import { slimPostForCard, withoutVotes } from "@/lib/hive/slimPostForCard";
import { safeJsonLdStringify } from "@/lib/utils/safeJsonLd";
import TagPageClient from "./TagPageClient";

const BASE_URL = APP_CONFIG.BASE_URL;

// ISR: cache the tag listing HTML for 6 hours. Tag feeds are a long tail
// reached mostly by crawlers, the list gains items slowly and live engagement
// loads client-side, so a long cache cuts ISR writes without visible staleness.
// `generateStaticParams` returning [] is required to opt into ISR on
// dynamic segments in Next 15 — `revalidate` alone is ignored.
//
// Must be a literal — Next statically parses this segment config and rejects
// imported constants. TAXONOMY tier = 6 hours; see config/revalidate.ts.
export const revalidate = 21600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

type Props = {
  params: Promise<{ tag: string }>;
};

// Cached + request-deduplicated: generateMetadata and the page body below
// share one Hive RPC instead of two.
const fetchPostsByTag = (tag: string) => getRankedPostsByTag(tag, 20);

function formatTagTitle(tag: string): string {
  return tag
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { tag } = await props.params;
  const decodedTag = decodeURIComponent(tag).replace(/^#/, '');
  const title = formatTagTitle(decodedTag);
  const tagUrl = `${BASE_URL}/blog/tag/${decodedTag}`;
  const posts = await fetchPostsByTag(decodedTag);
  const shouldIndex = posts.length > 0;

  return {
    title: `${title} - Skateboarding Posts`,
    description: `Browse skateboarding posts tagged with "${decodedTag}" on Skatehive. Discover tricks, spots, and content from the skateboarding community.`,
    alternates: {
      canonical: tagUrl,
    },
    openGraph: {
      title: `${title} - Skatehive`,
      description: `Skateboarding posts tagged "${decodedTag}" on Skatehive.`,
      url: tagUrl,
      siteName: "Skatehive",
      type: "website",
      images: [
        {
          url: "/ogimage.png",
          width: 1200,
          height: 630,
          alt: `Skatehive - ${title}`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} - Skatehive`,
      description: `Skateboarding posts tagged "${decodedTag}" on Skatehive.`,
      images: ["/ogimage.png"],
    },
    robots: {
      index: shouldIndex,
      follow: shouldIndex,
      googleBot: {
        index: shouldIndex,
        follow: shouldIndex,
      },
    },
    other: {
      "fc:frame": JSON.stringify({
        version: "next",
        imageUrl: `${BASE_URL}/ogimage.png`,
        button: {
          title: `#${decodedTag}`,
          action: { type: "launch_frame", name: "Skatehive", url: tagUrl },
        },
        postUrl: tagUrl,
      }),
      "fc:frame:image": `${BASE_URL}/ogimage.png`,
      "fc:frame:post_url": tagUrl,
    },
  };
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export default async function TagPage(props: Props) {
  const { tag } = await props.params;
  const rawTag = safeDecode(tag);
  const decodedTag = rawTag.replace(/^#/, '');

  // One cached page per tag: /blog/tag/Skateboarding and /blog/tag/%23skate
  // used to be separate ISR entries for the same feed. Hive tags are lowercase.
  const canonicalTag = decodedTag.trim().toLowerCase();
  if (!canonicalTag) notFound();
  if (canonicalTag !== rawTag) {
    permanentRedirect(`/blog/tag/${encodeURIComponent(canonicalTag)}`);
  }
  const title = formatTagTitle(decodedTag);

  const posts = await fetchPostsByTag(decodedTag);

  // CollectionPage JSON-LD
  const collectionJsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${title} - Skatehive`,
    description: `Skateboarding posts tagged "${decodedTag}" on Skatehive.`,
    url: `${BASE_URL}/blog/tag/${decodedTag}`,
    isPartOf: {
      "@type": "WebSite",
      name: "Skatehive",
      url: BASE_URL,
    },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: posts.length,
      itemListElement: posts
        .filter((p) => p?.author && p?.permlink)
        .slice(0, 10)
        .map((post, i) => ({
          "@type": "ListItem",
          position: i + 1,
          url: `${BASE_URL}/post/${post.author}/${post.permlink}`,
          name: post.title || "Skatehive Post",
        })),
    },
  };

  // BreadcrumbList JSON-LD
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: BASE_URL,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Blog",
        item: `${BASE_URL}/blog`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: title,
        item: `${BASE_URL}/blog/tag/${decodedTag}`,
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify(breadcrumbJsonLd),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdStringify(collectionJsonLd),
        }}
      />
      <TagPageClient tag={decodedTag} initialPosts={posts.map((post) => withoutVotes(slimPostForCard(post)))} />
    </>
  );
}
