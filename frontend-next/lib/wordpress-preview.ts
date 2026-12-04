import { normalizeWordPressUrls } from "./wordpress-media.mjs";

import "server-only";
import type { WPPost } from "@/lib/wordpress";

import { getWordPressConfig } from "./wordpress-config.mjs";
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

function getPreviewAuthorization(): string {
  const username = process.env.WP_PREVIEW_USERNAME;
  const password = process.env.WP_PREVIEW_APP_PASSWORD;

  if (!username || !password) {
    throw new Error("WordPress preview credentials are missing");
  }

  return `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
}

async function fetchPreviewData<T>(path: string): Promise<T> {
  const response = await fetch(
    `${wordpressApiUrl}/wp/v2${path}`,
    {
      headers: {
        Authorization: getPreviewAuthorization(),
        Accept: "application/json",
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(25000),
    }
  );

  if (!response.ok) {
    throw new Error(`WordPress preview request failed (${response.status})`);
  }

  return normalizeWordPressUrls(await response.json(), process.env) as T;
}

function getText(value?: EditableText): string {
  return value?.raw ?? value?.rendered ?? "";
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

  const latestAutosave = [...autosaves].sort(
    (a, b) =>
      Date.parse(b.modified ?? "") - Date.parse(a.modified ?? "")
  )[0];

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
