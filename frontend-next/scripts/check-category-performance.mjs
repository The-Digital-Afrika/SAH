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
  assert.match(upstream.headers.get('content-type'), /^image\//);
  const distDir = process.env.NEXT_BUILD_DIR || '.next';
  const { config } = JSON.parse(await readFile(new URL(`../${distDir}/required-server-files.json`, import.meta.url), 'utf8'));
  assert.equal(config.images.unoptimized, true, 'Rebuild with direct image delivery enabled');
  assert.notEqual(config.images.dangerouslyAllowLocalIP, true);
  console.log(JSON.stringify({ sampleImage: image, directImageBytes: originalBytes, contentType: upstream.headers.get('content-type'), delivery: 'direct' }));
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await app.close();
}
