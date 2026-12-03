import { NextResponse } from "next/server";

// Verified against the public seller records on 2026-12-03. Serving this
// locally keeps advertising independent of either WordPress or retired hosting.
const sellerRecords = ["google.com, pub-7390494468865717, DIRECT, f08c47fec0942fa0"];

export async function GET() {
  return new NextResponse(`${sellerRecords.join("\n")}\n`, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
