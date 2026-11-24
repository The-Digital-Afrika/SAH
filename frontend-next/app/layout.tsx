import type { Metadata } from "next";
import Script from "next/script";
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
    default: "Home&School",
    template: "%s | Home&School",
  },
  description:
    "Practical education, parenting, development, partner, and magazine resources for South African homeschooling families.",
  openGraph: {
    type: "website",
    siteName: "Home&School",
    title: "Home&School",
    description:
      "Practical education, parenting, development, partner, and magazine resources for South African homeschooling families.",
    url: siteUrl,
  },
  alternates: {
    canonical: siteUrl,
  },
  icons: {
    icon: "/icon.png",
    apple: "/apple-icon.png",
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
      <head>
        <Script id="google-tag-manager" strategy="beforeInteractive">{`
          (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
          new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
          j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
          'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
          })(window,document,'script','dataLayer','GTM-KFTSZQLX');
        `}</Script>
        <Script id="google-publisher-tag" src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossOrigin="anonymous" strategy="beforeInteractive" />
        <Script id="google-publisher-tag-setup" strategy="beforeInteractive">{`
          window.googletag = window.googletag || {cmd: []};
          googletag.cmd.push(function() {
            googletag.defineSlot('/23298734611/sahomeschooling_home_leaderboard', [728, 90], 'div-gpt-ad-1746803668687-0').addService(googletag.pubads());
            googletag.pubads().collapseEmptyDivs();
            googletag.pubads().enableSingleRequest();
            googletag.enableServices();
          });
        `}</Script>
      </head>
      <body>
        <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-KFTSZQLX" height="0" width="0" style={{ display: "none", visibility: "hidden" }} title="Google Tag Manager" /></noscript>
        <SiteTakeover ad={{ ...ad, takeover }}>{children}</SiteTakeover>
        <div style={{ overflow: "hidden", maxWidth: "100%" }}>
          <div id="div-gpt-ad-1746803668687-0" style={{ minWidth: 728, minHeight: 90 }} />
        </div>
        <Script id="google-publisher-tag-display" strategy="afterInteractive">{`
          googletag.cmd.push(function() {
            googletag.display('div-gpt-ad-1746803668687-0');
          });
        `}</Script>
        <SignupPopup />
      </body>
    </html>
  );
}

