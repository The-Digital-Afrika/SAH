import { getWordPressConfig } from "@/lib/wordpress-config.mjs";

import { createHmac, timingSafeEqual } from "node:crypto";
import { draftMode } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const postId = params.get("post_id");
  const expires = params.get("expires");
  const signature = params.get("signature");
  const secret = process.env.WP_PREVIEW_SECRET;

  const id = Number(postId);
  const expiry = Number(expires);

  if (
    !secret ||
    !postId ||
    !/^[1-9]\d*$/.test(postId) ||
    !Number.isSafeInteger(id) ||
    !expires ||
    !/^\d+$/.test(expires) ||
    !Number.isSafeInteger(expiry) ||
    !signature ||
    !/^[a-f0-9]{64}$/.test(signature)
  ) {
    return new NextResponse("Invalid preview link", { status: 401 });
  }

  const now = Math.floor(Date.now() / 1000);

  if (expiry <= now || expiry > now + 300) {
    return new NextResponse("Preview link expired", { status: 401 });
  }

  const expected = createHmac("sha256", secret)
    .update(`${postId}:${expires}`)
    .digest("hex");

  if (
    !timingSafeEqual(
      Buffer.from(signature, "hex"),
      Buffer.from(expected, "hex")
    )
  ) {
    return new NextResponse("Invalid preview signature", {
      status: 401,
    });
  }

    const draft = await draftMode();
  draft.enable();

  const previewToken = createHmac("sha256", secret)
    .update(`preview:${postId}:${expires}`)
    .digest("hex");

  const destination = new URL(`/preview/${id}`, getWordPressConfig(process.env).siteUrl);
  destination.searchParams.set("expires", expires);
  destination.searchParams.set("token", previewToken);

  const response = NextResponse.redirect(destination);

  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");

  return response;
}
