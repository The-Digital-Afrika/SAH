import fs from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
const report = JSON.parse(fs.readFileSync(new URL('docs/audits/cms-retirement-media.json', root)));
const mapping = {};
for (const row of report.results) {
  if (row.verified) mapping[row.source] = row.destination;
  else if (row.localUrl) {
    const bytes = fs.readFileSync(new URL('public' + row.localUrl, root));
    if (createHash('sha256').update(bytes).digest('hex') !== row.sha256) throw new Error('Local archive integrity failure');
    mapping[row.source] = row.localUrl;
  }
}
fs.writeFileSync(new URL('data/verified-cms-media.json', root), JSON.stringify(mapping, null, 2) + '\n');
// Load only after writing the verified mapping consumed by the normalizer.
const { normalizeWordPressUrls } = await import('../lib/wordpress-media.mjs');
for (const file of report.files) {
  const path = new URL(file, root);
  const before = JSON.parse(fs.readFileSync(path));
  const after = normalizeWordPressUrls(before, { NEXT_PUBLIC_STAGING: 'false' });
  fs.writeFileSync(path, file.endsWith('legacy-magazine-posts.json') ? JSON.stringify(after, null, 2) + '\n' : JSON.stringify(after));
  const remaining = JSON.stringify(after).match(/https?:\/\/(?:staging-)?cms\.homeandschool\.co\.za/g) || [];
  console.log(file, 'remaining retired URL occurrences:', remaining.length);
}
