# Home & School hosting independence

See [the current CMS retirement audit](cms-retirement.md) for the 4 December 2026 implementation, verified media, exact archives and remaining HTTP 401 restriction. The earlier results below are historical and do not describe current build access or the removed page-1788 fallback.

Production uses `NEXT_PUBLIC_WP_API_URL=https://homeandschool.co.za/wordpress/wp-json` and `NEXT_PUBLIC_SITE_URL=https://homeandschool.co.za`. Staging uses its own `NEXT_PUBLIC_WP_API_URL=https://staging.homeandschool.co.za/wordpress/wp-json`, its own public site URL and `NEXT_PUBLIC_STAGING=true`. Retain separate environment variables, build output and preview credentials for each deployment. No account or credential changes are required.

`/ads.txt` serves its seller records locally. On 3 December 2026 the public Home & School and retiring website responses both contained only `google.com, pub-7390494468865717, DIRECT, f08c47fec0942fa0`. The CMS ads.txt request failed; it is no longer required. Add any future verified seller records to the local route.

The PDF proxy accepts only the configured current WordPress origin and upload path. Production and staging cannot silently proxy each other's media. Retired domains are rejected before any request. Range streaming and local archived PDFs remain supported. The image optimizer no longer accepts the retired hosts.

## Advertising compatibility exception

Management requested that the existing Google Ad Manager `site` values (`homeandschool.co.za` and `sahomeschooling.com`) remain unchanged until active campaign targeting can be reviewed. The old value is an opaque targeting label; it does not fetch or require the retired website. Keep existing network and ad-unit identifiers as well. Changing their names is not necessary to retire a web server and could interrupt campaigns.

No connected Google Ad Manager account was available for inspecting private line-item rules. Before removing that label, the ad manager must review active and scheduled line items, custom targeting including AND/OR combinations and exclusions, inventory targeting, and creatives with externally hosted assets. Confirm delivery against the current domain before retiring the compatibility label. The repository tests cover the unchanged GPT slot paths, sizing, lifecycle and targeting labels; they cannot prove private campaign configuration or third-party creative hosting.

## Verification and historical records

Run `node --test tests/*.test.mjs` and `npm run build` from `frontend-next`. The hosting-independence tests simulate upstream outages, reject retired PDF hosts, and exercise production/staging PDF isolation. Production's build-time search sync reads the current CMS.

`node scripts/audit-legacy-media.mjs --verify` matches filenames against the current CMS export, checks the resulting media URLs without following redirects and writes the results to `docs/audits/legacy-media.json`. `node scripts/archive-unmatched-media.mjs` is a one-time migration tool that tries to preserve unmatched historical images as exact, self-contained local copies; it is not called by the app or build. `node scripts/migrate-legacy-media.mjs` updates only verified destinations and records unresolved sources in `docs/audits/media-migration.json`.

Historical root WordPress exports and the old static-page generators are migration inputs, not imports into the running Next.js app. Their old URLs do not establish runtime dependencies. The archived `wp-fallback-posts.json` and `legacy-magazine-posts.json` snapshots are used by tests, not production rendering; their media migration is recorded in the audit.

`node scripts/check-hosting-independence.cjs` runs the production app locally with fetches to the retired hosts blocked. It checks HTTP responses and rendered URLs for the homepage, Education, Magazines and ads.txt, rejects retired-host PDF requests, and asserts zero retired-host fetch attempts. It does not simulate private Google-hosted creative contents or VPS shutdown.

Do not shut down or alter a shared database, WordPress installation, media directory, proxy, or VPS service used by `cms.homeandschool.co.za` when retiring the old virtual host. Repository checks cannot verify VPS virtual-host separation or deployed environment settings. This change does not deploy, alter infrastructure, or change the public design.

## Results on 3 December 2026

- Verified 4,034 current CMS media destinations (HTTP success and image/PDF content type, no redirects).
- Preserved five unmatched original images locally, including byte counts and SHA-256 hashes in `docs/audits/local-media.json`.
- Replaced 4,922 legacy media URL occurrences in the two historical frontend snapshots; no unresolved media replacements remain. October and September PDFs use the verified compressed editions linked by the current CMS.
- Production build completed, including all 29 generated pages. The CMS returned an existing 401 for magazine page 1788; the build's existing fallback handled it.
- The built app passed the retired-host-offline smoke check with zero attempted retired-host fetches. Current CMS fetch failures were logged during that check, so HTTP 200 alone is not a guarantee of complete CMS content availability.
- Runtime ESLint checks and all 66 automated tests passed. Tests include ads.txt upstream independence, retired PDF host rejection, production/staging PDF separation, offline search, local archive integrity and unchanged Ad Manager compatibility values.

Remaining old-domain text is intentional Ad Manager targeting, historical non-media provenance/links in snapshots and root migration exports, and migration/test/audit evidence. None of those historical snapshots or root exports is imported into production rendering. Private Ad Manager creative dependencies and VPS service separation remain unverified externally; targeting was preserved as requested.
