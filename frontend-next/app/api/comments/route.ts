import { getWordPressConfig } from "@/lib/wordpress-config.mjs";
import { submitComment } from "@/lib/comment-submission";

export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_STAGING === "true") {
    return Response.json(
      { message: "Submissions are disabled on staging." },
      { status: 403 }
    );
  }

  const config = getWordPressConfig(process.env);
  return submitComment(request, { wordpressOrigin: config.wordpressBaseUrl, siteOrigin: config.siteUrl });
}
