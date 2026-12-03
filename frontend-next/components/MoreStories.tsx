import ArticleCard from "./ArticleCard";
import { getPosts } from "@/lib/wordpress";
import styles from "./MoreStories.module.css";

export default async function MoreStories({ exclude = [], count = 32 }: { exclude?: number[]; count?: number }) {
  const excluded = new Set(exclude);
  // The first count + excluded.length records contain enough candidates to
  // fill the block. Share that unfiltered query across category pages instead
  // of creating a persistent cache entry for every exclusion list.
  const requested = count + exclude.length;
  const posts = (await getPosts({ perPage: Math.min(100, requested), ...(requested > 100 ? { exclude } : {}) }))
    .filter(post => !excluded.has(post.id)).slice(0, count);
  if (!posts.length) return null;
  return (
    <section className={styles.section} aria-label="More from Home and School">
      <h2>More from Home&amp;School</h2>
      <div className={styles.grid}>
        {posts.map(post => <ArticleCard post={post} key={post.id} className="more-story-card" editorial />)}
      </div>
    </section>
  );
}
