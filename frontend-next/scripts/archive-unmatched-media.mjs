import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// One-time migration, never imported by the application. Keep exact copies of
// unmatched historical images locally so retirement cannot change their design.
const explicitSources = process.argv.slice(2);
const reportPath = new URL(explicitSources.length ? '../docs/audits/local-media.json' : '../docs/audits/legacy-media.json', import.meta.url);
const audit = explicitSources.length
  ? { sources: Object.fromEntries(explicitSources.map(source => [source, null])), results: {} }
  : JSON.parse(await readFile(reportPath, 'utf8'));
await mkdir(new URL('../docs/audits/', import.meta.url), { recursive: true });
for (const [source, destination] of Object.entries(audit.sources)) {
  if (destination) continue;
  const url = new URL(source);
  if (!/^(www\.)?sahomeschooling\.com$/.test(url.hostname)) throw new Error('Unexpected migration source');
  const suffix = url.pathname.match(/^\/wp-content\/uploads\/(\d{4}\/\d{2}\/[a-zA-Z0-9_.-]+)$/)?.[1];
  if (!suffix) throw new Error('Unexpected migration path');
  try {
    const r = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(20000) });
    const bytes = Buffer.from(await r.arrayBuffer());
    const contentType = r.headers.get('content-type');
    const image = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255);
    if (!r.ok || !contentType?.startsWith('image/') || !image) throw new Error(`Not an image: ${r.status} ${contentType}`);
    const localUrl = '/media-archive/' + suffix;
    const localPath = fileURLToPath(new URL('../public' + localUrl, import.meta.url));
    await mkdir(path.dirname(localPath), { recursive: true });
    await writeFile(localPath, bytes);
    audit.sources[source] = localUrl;
    audit.results[localUrl] = { ok: true, contentType, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), locallyArchived: true };
    console.log('Archived', source, 'as', localUrl);
  } catch (error) { console.log('Unresolved', source, error.message); }
}
await writeFile(reportPath, JSON.stringify(audit, null, 2) + '\n');
