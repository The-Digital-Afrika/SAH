import verifiedMedia from '../data/verified-cms-media.json' with { type: 'json' };
import { getWordPressConfig } from './wordpress-config.mjs';

/** Translate only media destinations verified by the retirement audit.
 * Unverified media stays unchanged so missing files remain visible in the audit.
 * Non-media WordPress links retain their installation-relative paths.
 * @param {unknown} value
 * @param {Record<string, string | undefined>} [env]
 * @returns {unknown}
 */
export function normalizeWordPressUrls(value, env = process.env) {
  const config = getWordPressConfig(env);
  function normalize(field) {
    if (typeof field === 'string') return field
      .replace(/https?:\\\/\\\/(?:staging-)?cms\.homeandschool\.co\.za(?:\\\/[^\s"'<>]*)?/g, source => source.replace(/\\\//g, '/'))
      .replace(/https?:\/\/(?:staging-)?cms\.homeandschool\.co\.za[^\s"'<>\\)]*/g, source => {
      const url = new URL(source.replace(/&amp;/g, '&'));
      const staging = url.hostname.startsWith('staging-');
      if (staging !== config.isStaging) return source;
      if (url.pathname.startsWith('/wp-content/')) return verifiedMedia[source] || source;
      return `${config.wordpressBaseUrl}${url.pathname}${url.search}${url.hash}`;
    });
    if (Array.isArray(field)) return field.map(normalize);
    if (field && typeof field === 'object') return Object.fromEntries(Object.entries(field).map(([key, item]) => [key, normalize(item)]));
    return field;
  }
  return normalize(value);
}
