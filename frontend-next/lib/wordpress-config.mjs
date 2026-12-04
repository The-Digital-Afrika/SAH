/** Path-aware configuration shared by the application and maintenance scripts.
 * Only the selected environment's current WordPress installation is trusted.
 * @param {Record<string, string | undefined>} [env]
 */
export function getWordPressConfig(env = process.env) {
  const configured = env.NEXT_PUBLIC_WP_API_URL;
  const staging = env.NEXT_PUBLIC_STAGING === 'true' ||
    (env.NEXT_PUBLIC_STAGING === undefined && (configured?.includes('://staging.homeandschool.co.za/') || env.NEXT_PUBLIC_SITE_URL === 'https://staging.homeandschool.co.za'));
  const siteUrl = staging ? 'https://staging.homeandschool.co.za' : 'https://homeandschool.co.za';
  const wordpressBaseUrl = `${siteUrl}/wordpress`;
  const wordpressApiUrl = `${wordpressBaseUrl}/wp-json`;
  if (configured && configured.replace(/\/$/, '') !== wordpressApiUrl) {
    throw new Error('WordPress API must use the selected environment’s current /wordpress/wp-json installation.');
  }
  if (env.NEXT_PUBLIC_SITE_URL && env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '') !== siteUrl) {
    throw new Error('Frontend and WordPress environments must match.');
  }
  return { siteUrl, wordpressBaseUrl, wordpressApiUrl, wordpressOrigin: siteUrl,
    mediaBaseUrl: `${wordpressBaseUrl}/wp-content/uploads/`,
    commentUrl: `${wordpressBaseUrl}/wp-comments-post.php`, isStaging: Boolean(staging) };
}
