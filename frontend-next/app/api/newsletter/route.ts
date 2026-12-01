import { submitNewsletter } from "@/lib/newsletter-submission";

export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_STAGING === "true") {
    return Response.json(
      { message: "Submissions are disabled on staging." },
      { status: 403 }
    );
  }

  return submitNewsletter(request, { siteOrigin: process.env.NEXT_PUBLIC_SITE_URL ?? "https://homeandschool.co.za" });
}
