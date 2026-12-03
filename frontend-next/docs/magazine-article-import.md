# Magazine articles from SA Homeschooling

`data/legacy-magazine-posts.json` is a historical snapshot of public magazine announcements, including September and October 2026. Editorial text, author and category information are retained. Its media references are migrated only after the Home & School destinations are verified; see `docs/hosting-independence.md` and `docs/audits/`. This does not create or modify posts in the CMS.

The current frontend reads live CMS posts and its self-contained local magazine archive. It does not merge this historical snapshot into production article listings. The snapshot remains useful for migration tests and comparison.

Article pages replace the old DFlip shell with a PDF reader through `/api/magazine-pdf`, which allows only the configured current Home & School WordPress media origin. Older archived PDFs are served locally from `public/magazines`. The retired website is not a PDF source. Historical imported post IDs are not used to submit CMS comments.

Magazine discovery optionally reads the published `magazine` page using only `id,slug,content`. The trashed page 1788 is never requested. A successful empty published-page result uses the existing hourly JSON cache; authentication and network failures are not persisted as absence. Newly publishing a valid page or magazine post is picked up through the existing `wordpress-json`/`wordpress-paginated` tags and the publishing webhook, or hourly revalidation.

The `magazine` and `issue` searches are both retained because either can find unique historical issues. Each requests up to 100 records per page with featured-media embedding and PDF-bearing article content, omitting unused post `meta`. Additional pages are requested only when the API reports them; results are deduplicated without truncating older issues. Local historical records, cover selection, description enrichment and date ordering remain in place. Optional magazine widgets stream through Suspense, and category article loading no longer awaits their completion. The earlier category cache compaction, request deduplication, image optimization and GAM-only advertising configuration are preserved.

PDFs open in the existing native browser reader. There is no PDF.js configuration, eager JavaScript array-buffer download, or application-owned page canvas cache to tune. Links to PDF readers disable Next.js prefetch and embedded iframes use lazy loading. The proxy forwards byte ranges, If-Range and conditional validators and streams the upstream body. Public anonymous PDFs can be kept only in the browser's private cache with validation on reuse. Credential-bearing requests, upstream `no-store` directives, and failures are not stored; no shared PDF cache is introduced. Multipart range requests are not supported. No PDF quality, compression, original files or viewer controls are changed.

Local validation on 3 December 2026: 86 tests passed; TypeScript and changed-file ESLint passed. The standard fresh-content prebuild remains blocked by the CMS REST 401; direct production compilation uses the existing snapshot. The read-only `node scripts/check-magazine-performance.mjs` check returned HTTP 206 with 65,536 bytes from a 10,088,259-byte current PDF, detected its linearization header, verified a suffix range and obtained HTTP 304 with zero bytes on conditional revalidation. A local historical PDF returned a 1,024-byte partial response. These are transfer checks, not measured mobile first-page timing improvements. Physical iOS Safari/Android Chrome memory, gesture and first-page rendering checks, and a live publish/revalidate test after authorized REST access is available, remain deployment-side validation tasks. No VPS changes or authentication weakening are required for these local edits.

Refresh the snapshot from the repository root:

```powershell
node scripts/sync-magazine-posts.mjs
```

The script reads public posts from `NEXT_PUBLIC_WP_API_URL` (defaulting to the current Home & School CMS) and writes the local snapshot only. Run the magazine tests after refreshing:

```powershell
cd frontend-next
node --test tests/magazine-posts.test.mjs
```
