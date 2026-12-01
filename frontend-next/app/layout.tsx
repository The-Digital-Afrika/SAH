import Script from "next/script";
import type { Metadata } from "next";
import { Bebas_Neue, Lato } from "next/font/google";
import SignupPopup from "@/components/SignupPopup";
import SiteTakeover from "@/components/SiteTakeover";
import { getAdByPlacement } from "@/lib/wordpress";
import { parseTakeoverConfig } from "@/lib/takeover";
import "./globals.css";
import "./brand.css";

const headingFont = Bebas_Neue({ weight: "400", subsets: ["latin"], variable: "--font-bebas", display: "swap" });
const bodyFont = Lato({ weight: ["400", "700", "900"], style: ["normal", "italic"], subsets: ["latin"], variable: "--font-lato", display: "swap" });

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://homeandschool.co.za";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Home & School",
    template: "%s | Home & School",
  },
  description:
    "Practical education, parenting, development, partner, and magazine resources for South African homeschooling families.",
  openGraph: {
    type: "website",
    siteName: "Home & School",
    title: "Home & School",
    description:
      "Practical education, parenting, development, partner, and magazine resources for South African homeschooling families.",
    url: siteUrl,
  },
  alternates: {
    canonical: siteUrl,
  },
  icons: {
    icon: "/icon.png?v=hs-flourish",
    apple: "/apple-icon.png?v=hs-flourish",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const ad = await getAdByPlacement("home-top");
  const takeover = parseTakeoverConfig(process.env.SITE_TAKEOVER_CONFIG) ?? ad.takeover;

  return (
    <html lang="en" className={`${headingFont.variable} ${bodyFont.variable}`}>
      <body>
        {(process.env.NEXT_PUBLIC_STAGING !== "true" ||
          process.env.NEXT_PUBLIC_ENABLE_TEST_ADS === "true" ||
          process.env.NEXT_PUBLIC_ENABLE_REAL_ADS === "true") && (
          <>
            <Script id="google-publisher-tag-setup" strategy="beforeInteractive">{`
              window.googletag = window.googletag || {cmd: []};
              googletag.cmd.push(function() {
                googletag.enableServices();
              });
            `}</Script>
            <Script
              id="google-publisher-tag"
              src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"
              crossOrigin="anonymous"
              strategy="beforeInteractive"
            />
          </>
        )}
        <SiteTakeover ad={{ ...ad, takeover }}>{children}</SiteTakeover>
        <SignupPopup />
      </body>
    </html>
  );
}

