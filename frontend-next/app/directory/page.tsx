import { isMigratedPartner, getDirectorySlug } from "@/lib/directory-migration";
import { getBusinessWebsite } from "@/lib/business-website";
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import SectionPageLayout from "@/components/SectionPageLayout";
import MoreStories from "@/components/MoreStories";
import { partners } from "@/lib/partners";
import { getWordPressPlaces } from "@/lib/wordpress-places";

export const metadata: Metadata = {
  title: "Partners",
  description: "Find learning providers, resource centres, study guides, and education partners for homeschool families.",
  alternates: {
    canonical: "/directory",
  },
  openGraph: {
    title: "Partners | SA Homeschooling & Beyond",
    description: "Find learning providers, resource centres, study guides, and education partners for homeschool families.",
    url: "/directory",
  },
};

export default async function DirectoryPage() {
  const places = await getWordPressPlaces().catch((error) => {
    console.error("Unable to load WordPress Places:", error);
    return [];
  });

  return (
    <div className="directory-page">
      <Header />

      <main className="directory-section-page">
        <SectionPageLayout idPrefix="directory">
        <section className="directory-list" aria-label="Partner listings">
          {partners.filter((partner) => !isMigratedPartner(partner.slug)).map((partner) => (
            <article className="directory-card" key={partner.slug}>
              <Image className="directory-logo" src={partner.logo} alt={`${partner.name} logo`} width={220} height={120} />
              <h2>{partner.name}</h2>
              <p>{partner.shortDescription}</p>
              <div className="directory-card-actions">
                <Link className="directory-readmore-link" href={`/directory/${partner.slug}`}>
                  View more
                </Link>
                {partner.website ? (
                  <a
                    className="directory-website-link"
                    href={partner.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Visit ${partner.name} official website`}
                  >
                    Visit Website
                  </a>
                ) : null}
              </div>
            </article>
          ))}
          {places.map((place) => {
            const media = place._embedded?.["wp:featuredmedia"]?.[0];
            const sizes = media?.media_details?.sizes;
            const image =
              sizes?.medium?.source_url ??
              sizes?.medium_large?.source_url ??
              media?.source_url;
            const website = getBusinessWebsite(place.meta?.business_website_url);

            return (
              <article className="directory-card" key={`wp-${place.id}`}>
                {image ? (
                  <Image
                    className="directory-logo"
                    src={image}
                    alt={media?.alt_text || place.title.rendered}
                    width={220}
                    height={120}
                    unoptimized
                  />
                ) : null}

                <h2>{place.title.rendered}</h2>
                <p>{place.excerpt.rendered.replace(/<[^>]*>/g, "").trim()}</p>

                <div className="directory-card-actions">
                  <Link
                    className="directory-readmore-link"
                    href={`/directory/${getDirectorySlug(place.id, place.slug)}`}
                  >
                    View more
                  </Link>
                  {website ? (
                    <a
                      className="directory-website-link"
                      href={website}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Visit ${place.title.rendered} official website`}
                    >
                      Visit Website
                    </a>
                  ) : null}
                </div>
              </article>
            );
          })}
        </section>

          <MoreStories />
        </SectionPageLayout>
      </main>

      <Footer />
    </div>
  );
}
