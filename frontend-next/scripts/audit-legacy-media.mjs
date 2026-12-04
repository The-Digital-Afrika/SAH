import { getWordPressConfig } from "../lib/wordpress-config.mjs";
const wordpress = getWordPressConfig(process.env);
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const files = ['data/search-posts.json', 'data/wp-fallback-posts.json', 'data/legacy-magazine-posts.json'];
const media = new Map();
function strings(value) {
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return typeof value === 'string' ? [value.replaceAll('\\/', '/')] : [];
}
const current = strings(JSON.parse(await readFile(new URL('../data/search-posts.json', import.meta.url), 'utf8'))).join('\n');
const currentByFilename = new Map();
for (const value of current.match(/https:\/\/(?:staging\.)?homeandschool\.co\.za\/wordpress\/wp-content\/[^\s"<>\\]+/gi) ?? []) {
  const url = new URL(value);
  url.search = '';
  url.hash = '';
  const filename = url.pathname.split('/').pop();
  if (!currentByFilename.has(filename)) currentByFilename.set(filename, new Set());
  currentByFilename.get(filename).add(url.toString());
}
const sources = new Map();
// Same issues, renamed to compressed editions by the current CMS. These
// filenames are present on its October/September article PDF links.
const filenameAliases = {
  'SA-Homeschooling-Magazine-October-2026.pdf': 'compressed-SA-Homeschooling-Magazine-October-2026.pdf',
  'SAHAB_Sept_2026_Full.pdf': 'SAHAB_Sept_2026_Compressed.pdf',
};
for (const file of files) {
  const text = strings(JSON.parse(await readFile(new URL('../' + file, import.meta.url), 'utf8'))).join('\n');
  const urls = [...new Set(text.match(/https?:\/\/(?:www\.)?sahomeschooling\.com\/[^\s"<>\\]+/gi) ?? [])];
  console.log(file, { legacyUrls: urls.length, media: urls.filter(url => url.includes('/wp-content/')).length });
  for (const url of urls.filter(url => url.includes('/wp-content/'))) {
    const target = new URL(url);
    target.protocol = 'https:';
    target.hostname = new URL(wordpress.wordpressBaseUrl).hostname;
    target.pathname = '/wordpress' + target.pathname;
    target.hash = '';
    const filename = target.pathname.split('/').pop();
    const candidates = currentByFilename.get(filenameAliases[filename] || filename);
    if (candidates?.size === 1) {
      const destination = [...candidates][0];
      media.set(destination, null);
      sources.set(url, destination);
    } else {
      sources.set(url, null);
    }
  }
}
console.log('CMS media matches', { matched: [...sources.values()].filter(Boolean).length, unresolved: [...sources.values()].filter(value => !value).length, uniqueDestinations: media.size });
console.log('No CMS filename match', [...sources].filter(([, value]) => !value).map(([url]) => url));
if (!process.argv.includes('--verify')) process.exit(0);
for (const url of [wordpress.siteUrl + '/ads.txt']) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: 'error' });
    const body = await r.text();
    console.log('ADS', url, r.status, body.length < 5000 ? body : body.slice(0, 100));
  } catch (error) { console.log('ADS', url, error.message); }
}
if (process.argv.includes('--reuse')) {
  const prior = JSON.parse(await readFile(new URL('../docs/audits/legacy-media.json', import.meta.url), 'utf8'));
  for (const url of media.keys()) {
    if (prior.results[url]?.ok) media.set(url, prior.results[url]);
  }
}
const queue = [...media.keys()].filter(url => !media.get(url));
let done = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const url = queue.shift();
    try {
      const r = await fetch(url, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(15000) });
      media.set(url, { status: r.status, contentType: r.headers.get('content-type'), ok: r.ok && /^(image\/|application\/pdf)/i.test(r.headers.get('content-type') ?? '') });
    } catch (error) { media.set(url, { ok: false, error: error.message }); }
    if (++done % 100 === 0) console.log('Verified', done, '/', media.size);
  }
}));
await mkdir(new URL('../docs/audits/', import.meta.url), { recursive: true });
await writeFile(new URL('../docs/audits/legacy-media.json', import.meta.url), JSON.stringify({ checkedAt: new Date().toISOString(), sources: Object.fromEntries(sources), results: Object.fromEntries(media) }, null, 2) + '\n');
console.log('Media verification', { total: media.size, passed: [...media.values()].filter(result => result.ok).length });
