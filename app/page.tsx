import { Metadata } from "next";
import HomePageClient from "./HomePageClient";
import { APP_CONFIG } from "@/config/app.config";
import { getInitialFeaturedSpot } from "@/lib/spotmap/featured";
import { buildMiniAppEmbed } from "@/lib/utils/metadata";
import { fetchFeedPage } from "@/lib/feed/feedApiFallback";

// Revalidate the SSR'd featured spot and feed every 5 minutes so the first paint
// stays fresh without making the homepage fully dynamic.
export const revalidate = 300;

export const metadata: Metadata = {
  title: "Skatehive - The Infinity Skateboard Magazine",
  description:
    "Discover the latest skateboarding content, tricks, spots, and community posts. Join the global skateboarding community on Skatehive. Post videos, earn crypto, find skate spots worldwide.",
  keywords: [
    "skatehive",
    "skateboarding",
    "skate community",
    "skateboard magazine",
    "skate videos",
    "skateboarding tricks",
    "skate spots",
    "crypto skateboarding",
    "hive blockchain",
    "skateboard content",
    "skate map",
    "skateparks",
  ],
  alternates: {
    canonical: APP_CONFIG.BASE_URL,
  },
  openGraph: {
    title: "Skatehive - The Infinity Skateboard Magazine",
    description:
      "The global skateboarding community. Post videos, find spots, earn crypto. Built by skaters, for skaters.",
    type: "website",
    url: APP_CONFIG.BASE_URL,
    siteName: "Skatehive",
    images: [
      {
        url: `${APP_CONFIG.BASE_URL}/ogimage.png`,
        width: 1200,
        height: 630,
        alt: "Skatehive - The Infinity Skateboard Magazine",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Skatehive - The Infinity Skateboard Magazine",
    description:
      "The global skateboarding community. Post videos, find spots, earn crypto. Built by skaters, for skaters.",
    images: [`${APP_CONFIG.BASE_URL}/ogimage.png`],
  },
  other: {
    // O metadata da pagina substitui o do layout, entao a tag do Base
    // precisa estar aqui tambem — "/" e a URL que o Base verifica.
    ...buildMiniAppEmbed({
      imageUrl: `${APP_CONFIG.BASE_URL}/ogimage.png`,
      buttonTitle: "Open Skatehive",
      url: APP_CONFIG.BASE_URL,
    }),
    "base:app_id": "6a8dafbb934c036b21810d81",
  },
};

const BASE_URL = APP_CONFIG.BASE_URL;

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Skatehive",
  url: BASE_URL,
  description: "The global skateboarding community platform. Post videos, find skate spots, earn crypto rewards.",
  potentialAction: {
    "@type": "SearchAction",
    target: `${BASE_URL}/blog/tag/{search_term_string}`,
    "query-input": "required name=search_term_string",
  },
};

const orgJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Skatehive",
  url: BASE_URL,
  logo: `${BASE_URL}/SKATE_HIVE_VECTOR_FIN.svg`,
  sameAs: [
    "https://x.com/Skate_Hive",
    "https://github.com/sktbrd/skatehive",
  ],
};

const navJsonLd = {
  "@context": "https://schema.org",
  "@type": "SiteNavigationElement",
  name: ["Home", "Magazine", "Map", "Tricks", "Games", "Bounties", "Leaderboard"],
  url: [
    BASE_URL,
    `${BASE_URL}/blog`,
    `${BASE_URL}/map`,
    `${BASE_URL}/tricks`,
    `${BASE_URL}/games`,
    `${BASE_URL}/bounties`,
    `${BASE_URL}/leaderboard`,
  ],
};

export default async function Home() {
  // Server-side initial spot for the "Discover a spot" sidebar widget
  // so the user doesn't see a skeleton on first paint. The client widget
  // re-fetches with geolocation as soon as it mounts and replaces this.
  // Feed page 1 is fetched in the same ISR generation (at most once per
  // `revalidate`), so the HTML already has the cards. On a slow or failed API
  // the client fetches page 1 itself, as before.
  const [initialFeaturedSpot, initialSnaps] = await Promise.all([
    getInitialFeaturedSpot(),
    // An empty page would freeze the home on empty until the next regeneration.
    fetchFeedPage(1, 8_000).then((page) => (page?.length ? page : null)).catch(() => null),
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(navJsonLd) }}
      />
      <HomePageClient initialFeaturedSpot={initialFeaturedSpot} initialSnaps={initialSnaps} />
    </>
  );
}
