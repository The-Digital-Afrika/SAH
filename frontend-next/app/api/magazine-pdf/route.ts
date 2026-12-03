
import { NextRequest, NextResponse } from "next/server";

const isStaging = process.env.NEXT_PUBLIC_STAGING === "true";

const wordpressApi = new URL(
  process.env.NEXT_PUBLIC_WP_API_URL ||
    (isStaging
      ? "https://staging.homeandschool.co.za/wordpress/wp-json"
      : "https://cms.homeandschool.co.za/wp-json")
);

const mediaPath =
  wordpressApi.pathname.replace(/\/wp-json\/?$/, "") +
  "/wp-content/uploads/";

// The flag chooses a default, but an explicit API URL selects the CMS.
// Trust only current Home & School hosts; the exact origin and media path
// checks below restrict each deployment to that one configured CMS.
const currentHosts = new Set([
  "homeandschool.co.za",
  "cms.homeandschool.co.za",
  "staging.homeandschool.co.za",
]);

const pdfFilename =
  /^[0-9]{4}\/[0-9]{2}\/[a-zA-Z0-9_.-]+\.pdf$/i;

function validRange(range: string) {
  if (range.length > 80) return false;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return false;
  const start = match[1] ? Number(match[1]) : undefined;
  const end = match[2] ? Number(match[2]) : undefined;
  return (start === undefined || Number.isSafeInteger(start)) &&
    (end === undefined || Number.isSafeInteger(end)) &&
    (start === undefined ? end! > 0 : end === undefined || end >= start);
}

function validContentRange(value: string | null) {
  const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(value ?? "");
  if (!match) return false;
  const start = Number(match[1]), end = Number(match[2]);
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end &&
    (match[3] === "*" || (Number.isSafeInteger(Number(match[3])) && end < Number(match[3])));
}

export async function GET(request: NextRequest) {
  const source = request.nextUrl.searchParams.get("url");
  const range = request.headers.get("range");

  if (!source) {
    return NextResponse.json(
      { error: "Missing PDF URL." },
      { status: 400 }
    );
  }

  let pdfUrl: URL;

  try {
    pdfUrl = new URL(source);
  } catch {
    return NextResponse.json(
      { error: "Invalid PDF URL." },
      { status: 400 }
    );
  }

  if (
    pdfUrl.protocol !== "https:" ||
    pdfUrl.port ||
    pdfUrl.username ||
    pdfUrl.password ||
    !currentHosts.has(pdfUrl.hostname) ||
    pdfUrl.origin !== wordpressApi.origin ||
    !pdfUrl.pathname.startsWith(mediaPath) ||
    !pdfFilename.test(
      pdfUrl.pathname.slice(mediaPath.length)
    ) ||
    pdfUrl.pathname.includes("..") ||
    Boolean(pdfUrl.search)
  ) {
    return NextResponse.json(
      { error: "PDF URL is not allowed." },
      { status: 400 }
    );
  }

  const upstreamHeaders = new Headers({
    accept: "application/pdf",
    "accept-encoding": "identity",
  });

  if (range) {
    if (!validRange(range)) return NextResponse.json({ error: "Invalid PDF range." }, { status: 416, headers: { "cache-control": "private, no-store" } });
    upstreamHeaders.set("range", range);
  }

  for (const name of ["if-range", "if-none-match", "if-modified-since"]) {
    const value = request.headers.get(name);
    if (value) upstreamHeaders.set(name, value);
  }
  let upstream: Response;
  try {
    upstream = await fetch(pdfUrl.toString(), {
      headers: upstreamHeaders,
      redirect: "error",
      cache: "no-store",
      signal: request.signal,
    });
  } catch {
    return NextResponse.json({ error: "Could not load magazine PDF." }, { status: 502, headers: { "cache-control": "private, no-store" } });
  }

  const preventStorage = request.headers.has("authorization") || request.headers.has("cookie") ||
    /\bno-store\b/i.test(upstream.headers.get("cache-control") ?? "") || upstream.headers.get("vary")?.trim() === "*";
  const responseHeaders = new Headers({
    // Browser-only storage, validated on each reuse. Never cache PDF data on
    // shared servers, or store responses to requests carrying credentials.
    "cache-control": preventStorage ? "private, no-store" : "private, no-cache",
    vary: "Cookie, Authorization",
    "x-content-type-options": "nosniff",
  });
  for (const name of ["etag", "last-modified"]) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  if (upstream.status === 304) return new NextResponse(null, { status: 304, headers: responseHeaders });

  if (!upstream.ok || !upstream.body) {
    const headers = new Headers({ "cache-control": "private, no-store" });
    const contentRange = upstream.headers.get("content-range");
    if (upstream.status === 416 && contentRange && /^bytes \*\/\d+$/.test(contentRange)) headers.set("content-range", contentRange);
    await upstream.body?.cancel().catch(() => undefined);
    return NextResponse.json(
      { error: "Could not load magazine PDF." },
      { status: upstream.status >= 400 ? upstream.status : 502, headers }
    );
  }

  const contentType = upstream.headers.get("content-type") ?? "application/pdf";
  const encoding = upstream.headers.get("content-encoding");
  const partialRange = upstream.headers.get("content-range");
  if (!/^application\/(pdf|octet-stream)(?:;|$)/i.test(contentType) ||
      (encoding && encoding !== "identity") ||
      (upstream.status === 206 && !validContentRange(partialRange))) {
    await upstream.body.cancel().catch(() => undefined);
    return NextResponse.json({ error: "Invalid PDF response." }, { status: 502, headers: { "cache-control": "private, no-store" } });
  }
  responseHeaders.set("content-type", contentType);
  responseHeaders.set("content-disposition", "inline");
  const acceptRanges = upstream.headers.get("accept-ranges");
  if (acceptRanges === "bytes" || acceptRanges === "none") responseHeaders.set("accept-ranges", acceptRanges);
  else if (upstream.status === 206) responseHeaders.set("accept-ranges", "bytes");

  const contentLength =
    upstream.headers.get("content-length");

  const contentRange =
    upstream.headers.get("content-range");

  if (contentLength) {
    responseHeaders.set("content-length", contentLength);
  }

  if (upstream.status === 206 && contentRange) {
    responseHeaders.set("content-range", contentRange);
  }

  return new NextResponse(upstream.body, {
    status: upstream.status === 206 ? 206 : 200,
    headers: responseHeaders,
  });
}
