import "server-only";
import { normalizeWordPressUrls } from "./wordpress-media.mjs";
import { getWordPressConfig } from "./wordpress-config.mjs";
import type { WPPost } from "@/lib/wordpress";

const { wordpressApiUrl } = getWordPressConfig(process.env);

type EditableText = {
  raw?: string;
  rendered?: string;
};

type EditablePost = Omit<WPPost, "title" | "excerpt" | "content"> & {
  title: EditableText;
  excerpt: EditableText;
  content: EditableText;
};

type PostAutosave = {
  id: number;
  modified?: string;
  title?: EditableText;
  excerpt?: EditableText;
  content?: EditableText;
};

export type WPPlacePreview = {
  id: number;
  date: string;
  modified: string;
  slug: string;
  link: string;
  status: string;
  featured_media: number;
  title: { rendered: string };
  excerpt: { rendered: string };
  content: { rendered: string };
  meta?: Record<string, unknown>;
  _embedded?: {
    "wp:featuredmedia"?: Array<{
      source_url?: string;
      alt_text?: string;
      media_details?: {
        width?: number;
        height?: number;
        sizes?: Record<
          string,
          { source_url: string; width: number; height: number }
        >;
      };
    }>;
  };
};

type EditablePlace = Omit<
  WPPlacePreview,
  "title" | "excerpt" | "content"
> & {
  title: EditableText;
  excerpt: EditableText;
  content: EditableText;
};

type PlaceAutosave = {
  id: number;
  modified?: string;
  title?: EditableText;
  excerpt?: EditableText;
  content?: EditableText;
  meta?: Record<string, unknown>;
};

function getPreviewAuthorization(): string {
  const username = process.env.WP_PREVIEW_USERNAME;
  const password = process.env.WP_PREVIEW_APP_PASSWORD;

  if (!username || !password) {
    throw new Error("WordPress preview credentials are missing");
  }

  return `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
}

async function fetchPreviewData<T>(path: string): Promise<T> {
  const response = await fetch(`${wordpressApiUrl}/wp/v2${path}`, {
    headers: {
      Authorization: getPreviewAuthorization(),
      Accept: "application/json",
    },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  });

  if (!response.ok) {
    throw new Error(`WordPress preview request failed (${response.status}) at ${path}`);
  }

  return normalizeWordPressUrls(await response.json(), process.env) as T;
}

function getText(value?: EditableText): string {
  return value?.raw ?? value?.rendered ?? "";
}

function getLatestAutosave<T extends { modified?: string }>(
  autosaves: T[]
): T | undefined {
  return [...autosaves].sort(
    (a, b) =>
      Date.parse(b.modified ?? "") - Date.parse(a.modified ?? "")
  )[0];
}

export async function getWordPressPreviewPost(
  postId: number
): Promise<WPPost> {
  if (!Number.isSafeInteger(postId) || postId <= 0) {
    throw new Error("Invalid WordPress post ID");
  }

  const post = await fetchPreviewData<EditablePost>(
    `/posts/${postId}?context=edit&_embed=1`
  );

  const autosaves = await fetchPreviewData<PostAutosave[]>(
    `/posts/${postId}/autosaves?context=edit`
  );

  const latestAutosave = getLatestAutosave(autosaves);

  return {
    ...post,
    title: {
      rendered: latestAutosave?.title
        ? getText(latestAutosave.title)
        : getText(post.title),
    },
    excerpt: {
      rendered: latestAutosave?.excerpt
        ? getText(latestAutosave.excerpt)
        : getText(post.excerpt),
    },
    content: {
      rendered: latestAutosave?.content
        ? getText(latestAutosave.content)
        : getText(post.content),
    },
  };
}

export async function getWordPressPreviewPlace(
  placeId: number
): Promise<WPPlacePreview> {
  if (!Number.isSafeInteger(placeId) || placeId <= 0) {
    throw new Error("Invalid WordPress Place ID");
  }

  const place = await fetchPreviewData<EditablePlace>(
    `/newspack_lst_place/${placeId}?context=edit&_embed=1`
  );

  const autosaves = await fetchPreviewData<PlaceAutosave[]>(
    `/newspack_lst_place/${placeId}/autosaves?context=edit`
  );

  const latestAutosave = getLatestAutosave(autosaves);

  return {
    ...place,
    title: {
      rendered: latestAutosave?.title
        ? getText(latestAutosave.title)
        : getText(place.title),
    },
    excerpt: {
      rendered: latestAutosave?.excerpt
        ? getText(latestAutosave.excerpt)
        : getText(place.excerpt),
    },
    content: {
      rendered: latestAutosave?.content
        ? getText(latestAutosave.content)
        : getText(place.content),
    },
    meta: latestAutosave?.meta ?? place.meta,
  };
}
