import { readFile, writeFile } from 'node:fs/promises';

// Apply only destinations independently verified by audit-legacy-media.mjs.
const audit = JSON.parse(await readFile(new URL('../docs/audits/legacy-media.json', import.meta.url), 'utf8'));
try {
  const local = JSON.parse(await readFile(new URL('../docs/audits/local-media.json', import.meta.url), 'utf8'));
  for (const [source, destination] of Object.entries(local.sources)) {
    if (destination && local.results[destination]?.ok) audit.sources[source] = destination;
  }
  Object.assign(audit.results, local.results);
} catch (error) { if (error.code !== 'ENOENT') throw error; }
const files = ['data/wp-fallback-posts.json', 'data/legacy-magazine-posts.json'];
let replacements = 0;
const unresolved = new Set();
function migrate(value) {
  if (Array.isArray(value)) return value.map(migrate);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, migrate(field)]));
  if (typeof value !== 'string' || !value.includes('sahomeschooling.com')) return value;
  return value.replaceAll('\\/', '/').replace(/https?:\/\/(?:www\.)?sahomeschooling\.com\/wp-content\/[^\s"'<>\\]+/gi, source => {
    const destination = audit.sources[source];
    if (!destination || !audit.results[destination]?.ok) {
      unresolved.add(source);
      return source;
    }
    replacements++;
    return destination;
  });
}
for (const file of files) {
  const path = new URL('../' + file, import.meta.url);
  const before = await readFile(path, 'utf8');
  const value = migrate(JSON.parse(before));
  await writeFile(path, JSON.stringify(value, null, file.includes('legacy-magazine') ? 2 : undefined) + (before.endsWith('\n') ? '\n' : ''));
}
await writeFile(new URL('../docs/audits/media-migration.json', import.meta.url), JSON.stringify({ verifiedAt: audit.checkedAt, replacements, unresolved: [...unresolved] }, null, 2) + '\n');
console.log({ replacements, unresolved: unresolved.size });
