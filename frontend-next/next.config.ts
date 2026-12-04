import { getWordPressConfig } from "./lib/wordpress-config.mjs";
const wordpress = getWordPressConfig(process.env);
import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_BUILD_DIR || ".next",
  async redirects() {
    return [
      { source: "/articles", destination: "/education", permanent: true },
      { source: "/category/education", destination: "/education", permanent: true },
      { source: "/category/development", destination: "/development", permanent: true },
      { source: "/category/parenting", destination: "/parenting", permanent: true },
      { source: "/category/partner-2", destination: "/partners", permanent: true },
      { source: "/category/cooking-bonding", destination: "/cooking-bonding", permanent: true },
      { source: "/category/cooking-and-bonding", destination: "/cooking-bonding", permanent: true },
      { source: "/category/ask-dalena", destination: "/ask-dalena", permanent: true },
    ];
  },
  experimental: {
    turbopackFileSystemCacheForDev: false,
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
  images: {
    // The VPS resolves the public host to loopback. Deliver images directly
    // without relaxing the optimizer's private-IP/SSRF protections.
    unoptimized: true,
    minimumCacheTTL: 3600,
    remotePatterns: [
      { protocol: "https", hostname: new URL(wordpress.mediaBaseUrl).hostname,
        pathname: new URL(wordpress.mediaBaseUrl).pathname + "**", search: "" },
      {
        protocol: "https",
        hostname: "secure.gravatar.com",
      },
    ],
  },
};

export default nextConfig;
