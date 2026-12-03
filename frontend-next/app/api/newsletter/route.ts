import { submitNewsletter } from "@/lib/newsletter-submission";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_STAGING === "true") {
    return Response.json(
      { error: "Submissions are disabled on staging." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  return submitNewsletter(request, { siteOrigin: process.env.NEXT_PUBLIC_SITE_URL ?? "https://homeandschool.co.za" });
}
