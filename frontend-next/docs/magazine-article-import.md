# Magazine articles from SA Homeschooling

`data/legacy-magazine-posts.json` is a historical snapshot of public magazine announcements, including September and October 2026. Editorial text, author and category information are retained. Its media references are migrated only after the Home & School destinations are verified; see `docs/hosting-independence.md` and `docs/audits/`. This does not create or modify posts in the CMS.

The current frontend reads live CMS posts and its self-contained local magazine archive. It does not merge this historical snapshot into production article listings. The snapshot remains useful for migration tests and comparison.

Article pages replace the old DFlip shell with a PDF reader through `/api/magazine-pdf`, which allows only the configured current Home & School WordPress media origin. Older archived PDFs are served locally from `public/magazines`. The retired website is not a PDF source. Historical imported post IDs are not used to submit CMS comments.

Refresh the snapshot from the repository root:

```powershell
node scripts/sync-magazine-posts.mjs
```

The script reads public posts from `NEXT_PUBLIC_WP_API_URL` (defaulting to the current Home & School CMS) and writes the local snapshot only. Run the magazine tests after refreshing:

```powershell
cd frontend-next
node --test tests/magazine-posts.test.mjs
```
