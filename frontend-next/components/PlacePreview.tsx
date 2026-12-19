import { partners } from "@/lib/partners";
import { migratedPartners } from "@/lib/directory-migration";
import sanitizeHtml from "sanitize-html";
import { getBusinessWebsite } from "@/lib/business-website";

import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import SectionSidebar from "@/components/SectionSidebar";
import NewsletterAdStack from "@/components/NewsletterAdStack";
import type { WPPlacePreview } from "@/lib/wordpress-preview";

function cleanPlaceHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      ...sanitizeHtml.defaults.allowedTags,
      "img", "figure", "figcaption", "iframe"
    ],
    allowedAttributes: {
      "*": ["class"],
      a: ["href", "title"],
      img: ["src", "srcset", "sizes", "alt", "width", "height", "loading"],
      iframe: ["src", "title", "width", "height", "loading"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedIframeHostnames: ["maps.google.com", "www.google.com"],
    allowProtocolRelative: false,
    nonTextTags: [
      "script", "style", "textarea", "option",
      "form", "button", "noscript"
    ],
    exclusiveFilter: (frame) =>
      frame.attribs.class?.split(/\s+/).includes("wpforms-container") ?? false,
  });
}

type PlacePreviewProps = {
  place: WPPlacePreview;
  isPreview?: boolean;
};

export default function PlacePreview({ place, isPreview = true }: PlacePreviewProps) {
  const legacyPartner = partners.find(
    (partner) => migratedPartners[partner.slug] === place.id
  );

  const website = getBusinessWebsite(place.meta?.business_website_url);
  const media = place._embedded?.["wp:featuredmedia"]?.[0];
  const imageSizes = media?.media_details?.sizes;

  const image =
    imageSizes?.large?.source_url ??
    imageSizes?.medium_large?.source_url ??
    imageSizes?.full?.source_url ??
    media?.source_url;

  const imageAlt = media?.alt_text || place.title.rendered;

  const pageBackgroundStyle = image
    ? ({
        "--page-bg-image": `url(${JSON.stringify(image)})`,
      } as CSSProperties)
    : undefined;

  const phoneValue = place.meta?.newspack_listings_contact_phone;

  const phone =
    typeof phoneValue === "string" && phoneValue.trim()
      ? phoneValue.trim()
      : "";

  return (
    <div className="directory-page partner-detail-page">
      <Header />

      <main
        className="directory-layout partner-detail-layout"
        style={pageBackgroundStyle}
      >
        <article className="partner-detail-card">
          {isPreview && (<div
            style={{
              padding: "10px 14px",
              marginBottom: "20px",
              background: "#fff0f5",
              border: "1px solid #e8b6c9",
              color: "#8b3158",
              fontSize: "13px",
              fontWeight: 600,
            }}
          >
            PREVIEW ONLY — Changes shown here are not published
            by viewing this page.
          </div>)}

          <Link className="partner-back-link" href="/directory">
            Back to partners
          </Link>

          <h2>{place.title.rendered}</h2>

          {image ? (
            <div style={{ margin: "24px 0", textAlign: "center" }}>
              <Image
                src={image}
                alt={imageAlt}
                width={520}
                height={320}
                unoptimized
                style={{
                  width: "100%",
                  maxWidth: "320px",
                  height: "auto",
                  objectFit: "contain",
                  margin: "0 auto",
                }}
              />
            </div>
          ) : null}

          <div
            className="partner-detail-section"
            style={{
              width: "100%",
              minWidth: 0,
              overflowWrap: "anywhere",
            }}
          >
            <div
              dangerouslySetInnerHTML={{
                __html: cleanPlaceHtml(place.content.rendered),
              }}
            />
          </div>

          {place.excerpt.rendered ? (
            <section className="partner-detail-section">
              <h2>Summary</h2>
              <div
                dangerouslySetInnerHTML={{
                  __html: cleanPlaceHtml(place.excerpt.rendered),
                }}
              />
            </section>
          ) : null}

          {phone ? (
            <section className="partner-detail-section">
              <h2>Want to know more?</h2>
              <h3>Phone</h3>
              <p>
                <a href={`tel:${phone}`}>{phone}</a>
              </p>
            </section>
          ) : null}

          {legacyPartner?.moreInfo?.length ? (
            <section className="partner-detail-section">
              <h2>More Information</h2>
              <ul>
                {legacyPartner.moreInfo
                  .filter((item) => item.href && item.href !== legacyPartner.website)
                  .map((item) => (
                    <li key={item.label}>
                      <a href={item.href} target="_blank" rel="noopener noreferrer">
                        {item.label}
                      </a>
                    </li>
                  ))}
              </ul>
            </section>
          ) : null}

          <div className="partner-detail-actions">
            {website ? (
              <a href={website} target="_blank" rel="noopener noreferrer">
                Visit Website
              </a>
            ) : null}
            <Link href="/directory">View all partners</Link>
          </div>
        </article>

        <SectionSidebar
          idPrefix={`place-preview-${place.id}`}
          className="directory-sidebar"
        >
          <NewsletterAdStack
            idPrefix={`place-preview-${place.id}`}
            formClassName="sidebar-newsletter labeled"
            showAds={false}
          />
        </SectionSidebar>
      </main>

      <Footer />
    </div>
  );
}
