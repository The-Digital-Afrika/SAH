import "server-only";
import { migratedPartners, getDirectorySlug } from "@/lib/directory-migration";

const WP_API = process.env.NEXT_PUBLIC_WP_API_URL;

export type WPPlace = {
  id: number;
  date: string;
  modified: string;
  link: string;
  slug: string;
  status: string;
  title: { rendered: string };
  excerpt: { rendered: string };
  content: { rendered: string };
  featured_media: number;
  meta?: Record<string, unknown>;
  _embedded?: {
    "wp:featuredmedia"?: Array<{
      source_url?: string;
      alt_text?: string;
      media_details?: {
        width?: number;
        height?: number;
        sizes?: Record<string, {
          source_url: string;
          width: number;
          height: number;
        }>;
      };
    }>;
  };
};

// Existing businesses and duplicate legacy entries.
const excludedIds = new Set([
  5987, 5509, 5351, 5349, 5330,
  4700, 4642, 4126, 4114,
]);

export async function getWordPressPlaces(): Promise<WPPlace[]> {
  if (!WP_API) {
    throw new Error("WordPress API URL is missing");
  }

  const places: WPPlace[] = [];
  let totalPages = 1;

  for (let page = 1; page <= totalPages; page++) {
    const response = await fetch(
      `${WP_API}/wp/v2/newspack_lst_place?status=publish&per_page=100&_embed=wp:featuredmedia&_fields=id,slug,status,title,excerpt,featured_media,meta.business_website_url,_links,_embedded&page=${page}`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      }
    );

    if (!response.ok) {
      throw new Error(
        `WordPress Places request failed: ${response.status}`
      );
    }

    const results: WPPlace[] = await response.json();

    places.push(...results);

    totalPages = Number(
      response.headers.get("X-WP-TotalPages") || "1"
    );
  }

  return places.filter(
    (place) =>
      place.status === "publish" &&
      (!excludedIds.has(place.id) || Object.values(migratedPartners).includes(place.id)) &&
      !place.slug.startsWith("elementor-")
  );
}

export async function getWordPressPlaceBySlug(
  slug: string
): Promise<WPPlace | null> {
  if (!WP_API) {
    throw new Error("WordPress API URL is missing");
  }

  const id = Object.prototype.hasOwnProperty.call(migratedPartners, slug)
    ? migratedPartners[slug]
    : undefined;

  const endpoint = id
    ? `${WP_API}/wp/v2/newspack_lst_place?include=${id}&status=publish&per_page=1&_embed=wp:featuredmedia`
    : `${WP_API}/wp/v2/newspack_lst_place?slug=${encodeURIComponent(slug)}&status=publish&_embed=wp:featuredmedia`;

  const response = await fetch(endpoint, {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });

  if (response.status === 404) return null;

  if (!response.ok) {
    throw new Error(
      `WordPress Place request failed: ${response.status}`
    );
  }

  const data = await response.json();
  const place: WPPlace | undefined = data[0];

  if (!place || place.status !== "publish") return null;

  if (excludedIds.has(place.id) &&
      !Object.values(migratedPartners).includes(place.id)) {
    return null;
  }

  if (place.slug.startsWith("elementor-")) return null;

  if (getDirectorySlug(place.id, place.slug) !== slug) return null;

  return place;
}
