import { NextRequest, NextResponse } from "next/server";

const isStaging = process.env.NEXT_PUBLIC_STAGING === "true";

const allowedHosts = new Set(
  isStaging
    ? ["staging.homeandschool.co.za"]
    : ["homeandschool.co.za", "cms.homeandschool.co.za", "sahomeschooling.com", "www.sahomeschooling.com"]
);

const allowedPath = (hostname: string) => isStaging || hostname === "homeandschool.co.za"
  ? /^\/wordpress\/wp-content\/uploads\/[0-9]{4}\/[0-9]{2}\/[a-zA-Z0-9_.-]+\.pdf$/i
  : /^\/wp-content\/uploads\/[0-9]{4}\/[0-9]{2}\/[a-zA-Z0-9_.-]+\.pdf$/i;



export async function GET(request: NextRequest) {
  const source = request.nextUrl.searchParams.get("url");
  const range = request.headers.get("range");

  if (!source) {
    return NextResponse.json({ error: "Missing PDF URL." }, { status: 400 });
  }

  let pdfUrl: URL;

  try {
    pdfUrl = new URL(source);
  } catch {
    return NextResponse.json({ error: "Invalid PDF URL." }, { status: 400 });
  }

  if (
    pdfUrl.protocol !== "https:" ||
    pdfUrl.port ||
    pdfUrl.username ||
    pdfUrl.password ||
    !allowedHosts.has(pdfUrl.hostname) ||
    !allowedPath(pdfUrl.hostname).test(pdfUrl.pathname) ||
    pdfUrl.pathname.includes("..") ||
    Boolean(pdfUrl.search)
  ) {
    return NextResponse.json({ error: "PDF URL is not allowed." }, { status: 400 });
  }

  const upstreamHeaders = new Headers({
    accept: "application/pdf",
  });

  if (range) {
    upstreamHeaders.set("range", range);
  }

  const upstream = await fetch(pdfUrl.toString(), {
    headers: upstreamHeaders,
    redirect: "error",
    cache: "no-store",
  });

  if (!upstream.ok || !upstream.body) {
    return NextResponse.json({ error: "Could not load magazine PDF." }, { status: upstream.status || 502 });
  }

  const responseHeaders = new Headers({
    "content-type": upstream.headers.get("content-type") ?? "application/pdf",
    "content-disposition": "inline",
    "cache-control": "private, no-store",
    "accept-ranges": upstream.headers.get("accept-ranges") ?? "bytes",
  });
  const contentLength = upstream.headers.get("content-length");
  const contentRange = upstream.headers.get("content-range");

  if (contentLength) responseHeaders.set("content-length", contentLength);
  if (contentRange) responseHeaders.set("content-range", contentRange);

  return new NextResponse(upstream.body, {
    status: upstream.status === 206 ? 206 : 200,
    headers: responseHeaders,
  });
}
