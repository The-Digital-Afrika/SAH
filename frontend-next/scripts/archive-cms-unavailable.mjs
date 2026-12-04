// One-time, read-only migration utility. Never imported by the application/build.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
const path = new URL('docs/audits/cms-retirement-media.json', root);
const report = JSON.parse(await fs.readFile(path));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const existing = new Map();
for (const name of await fs.readdir(new URL('public/magazines/', root))) {
  if (name.endsWith('.pdf')) existing.set(hash(await fs.readFile(new URL('public/magazines/' + name, root))), '/magazines/' + name);
}
for (const row of report.results.filter(row => row.destination && !row.verified && !row.localUrl)) {
  const source = new URL(row.source);
  if (source.protocol !== 'https:' || source.hostname !== 'cms.homeandschool.co.za' || source.search || !/^\/wp-content\/uploads\/\d{4}\/\d{2}\/[\w.-]+$/.test(source.pathname)) throw new Error('Unexpected archival source');
  const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(90000) });
  if (!response.ok) { console.log('UNRESOLVED', source.pathname, response.status); continue; }
  const bytes = Buffer.from(await response.arrayBuffer());
  const type = response.headers.get('content-type') || '';
  const pdf = type.startsWith('application/pdf') && bytes.subarray(0, 5).toString() === '%PDF-';
  const png = type.startsWith('image/png') && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (!pdf && !png) throw new Error('Unexpected archival content');
  row.sha256 = hash(bytes); row.bytes = bytes.length;
  row.localUrl = existing.get(row.sha256) || '/media-archive/cms-retirement/' + source.pathname.split('/').pop();
  if (!existing.has(row.sha256)) {
    await fs.mkdir(new URL('public/media-archive/cms-retirement/', root), { recursive: true });
    await fs.writeFile(new URL('public' + row.localUrl, root), bytes);
  }
  row.locallyArchived = true;
  await fs.writeFile(path, JSON.stringify(report, null, 2) + '\n');
  console.log('PRESERVED', source.pathname, row.localUrl, row.bytes, row.sha256);
}
