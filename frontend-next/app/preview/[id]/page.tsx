import { previewTimeSeconds } from "@/lib/preview-time";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Metadata } from "next";
import { draftMode } from "next/headers";
import { notFound } from "next/navigation";
import { ArticleDisplay } from "@/components/ArticlePage";
import PlacePreview from "@/components/PlacePreview";
import {
  getWordPressPreviewPlace,
  getWordPressPreviewPost,
} from "@/lib/wordpress-preview";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Content Preview | Home and School",
  robots: {
    index: false,
    follow: false,
  },
};

type PreviewPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    expires?: string;
    token?: string;
  }>;
};

export default async function PreviewPage({
  params,
  searchParams,
}: PreviewPageProps) {
  const { id } = await params;
  const { expires, token } = await searchParams;
  const secret = process.env.WP_PREVIEW_SECRET;

  const postId = Number(id);
  const expiry = Number(expires);
  const now = previewTimeSeconds();

  if (
    !secret ||
    !/^[1-9]\d*$/.test(id) ||
    !Number.isSafeInteger(postId) ||
    !expires ||
    !/^\d+$/.test(expires) ||
    !Number.isSafeInteger(expiry) ||
    expiry <= now ||
    expiry > now + 300 ||
    !token ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    notFound();
  }

  const expectedToken = createHmac("sha256", secret)
    .update(`preview:${id}:${expires}`)
    .digest("hex");

  if (
    !timingSafeEqual(
      Buffer.from(token, "hex"),
      Buffer.from(expectedToken, "hex")
    )
  ) {
    notFound();
  }

  const { isEnabled } = await draftMode();

  if (!isEnabled) {
    notFound();
  }

    try {
    const place = await getWordPressPreviewPlace(postId);
    return <PlacePreview place={place} />;
  } catch (error) {
    const isPlaceNotFound =
      error instanceof Error &&
      error.message.includes("(404)") &&
      error.message.includes(
        `at /newspack_lst_place/${postId}?`
      );

    if (isPlaceNotFound) {
      const post = await getWordPressPreviewPost(postId);
      return <ArticleDisplay post={post} isPreview />;
    }

    throw error;
  }
}
