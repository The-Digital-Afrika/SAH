import type { Metadata } from "next";
import AdBanner from "@/components/AdBanner";
import Image from "next/image";
import Link from "next/link";
import { Fragment } from "react";
import CategorySection from "@/components/CategorySection";
import FeaturedStoryCard from "@/components/FeaturedStoryCard";
import MagazineCard from "@/components/MagazineCard";
import libraryStyles from "@/components/MagazineLibrary.module.css";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import NewsletterForm from "@/components/NewsletterForm";
import SectionPageLayout from "@/components/SectionPageLayout";
import magazineStyles from "@/components/HomeMagazineFeature.module.css";
import communityStyles from "@/components/HomeCommunitySignup.module.css";
import homeStyles from "@/components/HomeArticleGrids.module.css";
import indexedPosts from "@/data/search-posts.json";
import {
  getMagazinePosts,
  getMagazineReaderUrl,
  getPosts,
  getPostsByCategory,
  getPostsByTag,
  type MagazineIssue,
  type WPPost,
} from "@/lib/wordpress";

export const metadata: Metadata = {
  title: { absolute: "Home & School" },
  description:
    "Education, parenting, development, magazine, and partner resources for South African homeschool families.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "Home & School",
    description:
      "Education, parenting, development, magazine, and partner resources for South African homeschool families.",
    url: "/",
  },
};

export default async function Home() {
  const categoryConfigs = [
    {
      slug: "education",
      name: "Education",
      description: "Education stories and guides",
    },
    {
      slug: "parenting",
      name: "Parenting",
      description: "Parenting stories and support",
    },
    {
      slug: "development",
      name: "Development",
      description: "Development stories and guides",
    },
    {
      slug: "cooking-bonding",
      name: "Cooking & Bonding",
      description: "Cooking and bonding stories",
    },
  ];
  const [livePosts, leadResult, magazines, partnerSection, ...categorySections] = await Promise.all([
    getPosts({ perPage: 40 }),
    getPostsByTag("lead-story", 1, 1),
    getMagazinePosts(),
    getPostsByCategory("partner-2", 1, 4),
    ...categoryConfigs.map((category) => getPostsByCategory(category.slug, 1, 4)),
  ]);
  const posts = livePosts.length ? livePosts : (indexedPosts as unknown as WPPost[]).slice(0, 40);
  const featuredPost = leadResult.posts[0] ?? posts[0];
  const featuredMagazine = magazines[0];
  const sidebarFeatures = [<HomeMagazineFeature issue={featuredMagazine} key="latest-magazine" />];

  return (
    <div className={`home-page modern-home ${homeStyles.page}`}>
      <Header />

      <main>
        <SectionPageLayout idPrefix="home" sidebarFeatures={sidebarFeatures}>
          <section className="home-editorial-showcase" aria-label="Featured homeschool stories">
            {featuredPost ? <FeaturedStoryCard post={featuredPost} home /> : null}

            <CategorySection category={{ name: "Top stories" }} posts={posts.slice(0, 4)} />
            <CategorySection category={{ name: "Partners" }} posts={partnerSection.posts} limit={4} />
            {!posts.length ? (
              <p className="archive-loading">Latest stories are temporarily unavailable. Please check back soon.</p>
            ) : null}
          </section>


          <AdBanner placement="home-middle" idSuffix="before-community" wrapClassName="home-ad-row modern-ad-row mobile-hide-before-community" fallback />

          <section className={communityStyles.section} data-home-community-signup aria-label="Community signup">
            <NewsletterForm
              idPrefix="home-community"
              className={`compact-form ${communityStyles.form}`}
              title="Join our community"
            />
          </section>


          <AdBanner placement="home-middle" idSuffix="before-categories"
            wrapClassName="home-ad-row modern-ad-row home-category-ad mobile-after-community" fallback />

          {categorySections.map((section, index) => {
            const config = categoryConfigs[index];

            return section.category ? (
              <Fragment key={config.slug}>
                <CategorySection
                  category={{
                    ...section.category,
                    slug: config.slug,
                    name: config.name,
                    description: config.description,
                  }}
                  posts={section.posts}
                  limit={4}
                />
                {index < categorySections.length - 1 ? (
                  <AdBanner placement="home-middle" idSuffix={`category-${config.slug}`}
                    wrapClassName={`home-ad-row modern-ad-row home-category-ad mobile-after-${config.slug}`} fallback />
                ) : null}
              </Fragment>
            ) : null;
          })}

          <AdBanner
            placement="home-middle"
            idSuffix="before-magazines"
            wrapClassName="home-ad-row modern-ad-row home-category-ad mobile-before-magazines"
            fallback
          />

          <section className={homeStyles.magazines} aria-labelledby="home-magazines-title">
            <h2 id="home-magazines-title">Magazines</h2>
            <div className={libraryStyles.grid}>
              {magazines.slice(0, 4).map(issue => <MagazineCard issue={issue} home key={issue.id} />)}
            </div>
            <Link href="/magazines">Browse all magazines</Link>
          </section>

          <AdBanner placement="home-middle" idSuffix="before-resources"
            wrapClassName="home-ad-row modern-ad-row home-category-ad mobile-after-cooking" fallback />

          <CategorySection category={{ name: "More stories" }} posts={posts.slice(12)} limit={4} />
        </SectionPageLayout>
      </main>

      <AdBanner
        placement="home-bottom"
        idSuffix="homepage-footer"
        wrapClassName="home-ad-row modern-ad-row"
        variant="google-ad-slot--wide-banner"
      />
      <Footer flush />
    </div>
  );
}

function HomeMagazineFeature({ issue }: { issue?: MagazineIssue }) {
  const cover = issue?.coverImage;
  const href = issue ? getMagazineReaderUrl(issue) ?? "/magazines" : "/magazines";
  const target = href === "/magazines" ? undefined : "_blank";

  return (
    <section className={magazineStyles.feature} data-home-sidebar-magazine aria-labelledby="home-latest-magazine-title">
      <div className={magazineStyles.heading}>
        <h3 id="home-latest-magazine-title">Latest Home &amp; School</h3>
        <p>Read your favourite magazine in a convenient PDF form.</p>
      </div>
      {cover ? (
        <Link className={magazineStyles.cover} href={href} prefetch={false} target={target} rel={target ? "noopener noreferrer" : undefined}>
          <Image src={cover.src} alt={cover.alt} width={cover.width} height={cover.height}
            sizes="(max-width: 1100px) calc(100vw - 32px), 300px" />
        </Link>
      ) : null}
      <div className={magazineStyles.action}>
        <a className={magazineStyles.read} href={href} target={target} rel={target ? "noopener noreferrer" : undefined}>Read now</a>
      </div>
    </section>
  );
}
