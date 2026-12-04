import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
const files = ['data/search-posts.json', 'data/wp-fallback-posts.json', 'data/legacy-magazine-posts.json'];
const sources = new Set();
function walk(value) {
  if (typeof value === 'string') {
    for (const match of value.replace(/\\\//g, '/').matchAll(/https?:\/\/(?:staging-)?cms\.homeandschool\.co\.za[^\s"'<>\\)]*/g)) sources.add(match[0].replace(/&amp;/g, '&'));
  } else if (value && typeof value === 'object') Object.values(value).forEach(walk);
}
for (const file of files) walk(JSON.parse(fs.readFileSync(new URL(file, root))));
const reportPath = new URL('docs/audits/cms-retirement-media.json', root);
const previous = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath)) : { results: [] };
// Preserve original provenance after snapshots have already been migrated.
for (const row of previous.results) sources.add(row.source);
const results = new Map(previous.results.filter(row => row.verified || row.localUrl).map(row => [row.source, row]));
const pending = [...sources].filter(source => !results.has(source));
const save = () => fs.writeFileSync(reportPath, JSON.stringify({ checkedAt: new Date().toISOString(), files, results: [...results.values()] }, null, 2) + '\n');
let completed = 0;
await Promise.all(Array.from({ length: 12 }, async () => {
  while (pending.length) {
    const source = pending.shift();
    const parsed = new URL(source);
    if (!parsed.pathname.startsWith('/wp-content/uploads/')) { results.set(source, { source, verified: false, reason: 'Not a media URL; requires review' }); continue; }
    const destination = `https://${parsed.hostname.startsWith('staging-') ? 'staging.' : ''}homeandschool.co.za/wordpress${parsed.pathname}${parsed.search}`;
    try {
      const response = await fetch(destination, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(12000) });
      const type = response.headers.get('content-type') || '';
      results.set(source, { source, destination, status: response.status, type, verified: response.ok && /^(image\/|application\/pdf)/i.test(type) });
    } catch (error) { results.set(source, { source, destination, verified: false, reason: error.name }); }
    if (++completed % 100 === 0) { save(); console.log(`Checked ${completed}/${sources.size}; verified ${[...results.values()].filter(r => r.verified).length}`); }
  }
}));
save();
console.log(JSON.stringify({ total: sources.size, verified: [...results.values()].filter(r => r.verified).length, report: fileURLToPath(reportPath) }));

