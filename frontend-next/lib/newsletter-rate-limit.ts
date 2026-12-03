import "server-only";
import { createHmac, randomBytes } from "node:crypto";

type Decision = { allowed: boolean; retryAfter: number };
export type NewsletterLimiter = { request: (client: string | null) => Decision; email: (email: string) => Decision };

// Bounded, process-local protection. No raw addresses or IPs are retained.
export function createNewsletterLimiter(now: () => number = Date.now): NewsletterLimiter {
  const salt = randomBytes(32);
  const buckets = new Map<string, { count: number; until: number }>();
  function take(rules: Array<[string, string, number, number]>): Decision {
    const time = now();
    for (const [key, value] of buckets) if (value.until <= time) buckets.delete(key);
    const checks = rules.map(([kind, identity, limit, window]) => ({ key: kind + createHmac("sha256", salt).update(identity).digest("hex"), limit, window }));
    for (const { key, limit } of checks) {
      const entry = buckets.get(key);
      if (entry && entry.count >= limit) return { allowed: false, retryAfter: Math.max(1, Math.ceil((entry.until - time) / 1000)) };
    }
    // Do not evict live identities to admit new ones: that bypasses limits.
    if (buckets.size + checks.filter(check => !buckets.has(check.key)).length > 10_000) return { allowed: false, retryAfter: 60 };
    for (const { key, window } of checks) {
      const entry = buckets.get(key) ?? { count: 0, until: time + window };
      entry.count++;
      buckets.set(key, entry);
    }
    return { allowed: true, retryAfter: 0 };
  }
  return {
    request: client => take([["global", "all", 60, 60_000], ["client", client ?? "shared", client ? 5 : 20, 600_000]]),
    email: email => take([["email", email.trim().toLowerCase(), 3, 3_600_000]]),
  };
}

export const newsletterLimiter = createNewsletterLimiter();
