import { getWordPressConfig } from "../lib/wordpress-config.mjs";
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import next from 'next';

const app = next({ dev: false, hostname: '127.0.0.1', port: 0 });
let server;
try {
  await app.prepare();
  server = createServer(app.getRequestHandler());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const path of process.argv.includes('--images-only') ? [] : ['/education?page=2', '/cooking-bonding?page=2']) {
    const r = await fetch(origin + path, { signal: AbortSignal.timeout(90000) });
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.ok(html.includes(path.replace('page=2', 'page=1')), 'Pagination must retain query parameters');
    console.log('PASS', path, 'pagination retained;', r.headers.get('cache-control'));
  }
  const posts = JSON.parse(await readFile(new URL('../data/search-posts.json', import.meta.url), 'utf8'));
  const media = posts[0]._embedded['wp:featuredmedia'][0];
  const exportedImage = new URL(media.media_details?.sizes?.large?.source_url || media.source_url);
  const api = new URL(getWordPressConfig(process.env).wordpressApiUrl);
  const image = api.origin + api.pathname.replace(/\/wp-json\/?$/, '') + exportedImage.pathname.slice(exportedImage.pathname.indexOf('/wp-content/'));
  const upstream = await fetch(image, { redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.equal(upstream.status, 200, 'Sample public image must be accessible without authentication');
  const originalBytes = (await upstream.arrayBuffer()).byteLength;
  const imagePath = origin + '/_next/image?' + new URLSearchParams({ url: image, w: '384', q: '75' });
  const optimized = await fetch(imagePath, { headers: { accept: 'image/webp' }, signal: AbortSignal.timeout(30000) });
  assert.equal(optimized.status, 200);
  assert.match(optimized.headers.get('content-type'), /^image\//);
  const optimizedBytes = (await optimized.arrayBuffer()).byteLength;
  console.log(JSON.stringify({ sampleImage: image, originalBytes, optimized384pxBytes: optimizedBytes, contentType: optimized.headers.get('content-type') }));
  const warm = await fetch(imagePath, { headers: { accept: 'image/webp' } });
  assert.equal(warm.status, 200);
  await warm.arrayBuffer();
  console.log('Image optimizer warm cache:', warm.headers.get('x-nextjs-cache'));
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await app.close();
}
