/**
 * Server-side view of public/data/cinema.json. Import it only from server
 * components: client code gets the lean list below as props, and the active
 * film's description and soundtrack from /data/cinema/<slug>.json, which
 * scripts/split-cinema-details.mjs writes before dev and build.
 */
import cinemaData from "@/public/data/cinema.json";

export interface CinemaSoundtrackTrack {
  part: string;
  song: string;
}

export interface CinemaVideo {
  slug: string;
  title: string;
  brand: string;
  year: number | null;
  embedUrl: string;
  thumbnail: string;
  description: string;
  channel: string;
  link: string;
  soundtrack?: CinemaSoundtrackTrack[];
  skaters?: string[];
  cast?: string[];
  type?: string;
  dataSource?: string;
  svsSlug?: string;
}

/** What the playlist and search need for every film. */
export type CinemaListItem = Pick<
  CinemaVideo,
  "slug" | "title" | "brand" | "year" | "thumbnail" | "channel" | "embedUrl" | "link"
> &
  Pick<CinemaVideo, "skaters" | "cast">;

/** Fetched for the playing film only. */
export type CinemaDetails = Pick<CinemaVideo, "description" | "soundtrack">;

export const cinemaVideos = cinemaData.videos as CinemaVideo[];
export const cinemaBrands = cinemaData.brands as string[];

export function toListItem(v: CinemaVideo): CinemaListItem {
  const item: CinemaListItem = {
    slug: v.slug,
    title: v.title,
    brand: v.brand,
    year: v.year,
    thumbnail: v.thumbnail,
    channel: v.channel,
    embedUrl: v.embedUrl,
    link: v.link,
  };
  if (v.skaters?.length) item.skaters = v.skaters;
  if (v.cast?.length) item.cast = v.cast;
  return item;
}

export const cinemaList = cinemaVideos.map(toListItem);
