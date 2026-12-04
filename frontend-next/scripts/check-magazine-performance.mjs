import { getWordPressConfig } from "../lib/wordpress-config.mjs";
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import next from 'next';

const api = new URL(getWordPressConfig(process.env).wordpressApiUrl);
const pdf = process.env.MAGAZINE_PERF_PDF_URL || `${api.origin}${api.pathname.replace(/\/wp-json\/?$/, '')}/wp-content/uploads/2026/11/compressed-SA-Homeschooling-Magazine-October-2026.pdf`;
const app = next({ dev: false, hostname: '127.0.0.1', port: 0 });
let server;
try {
  await app.prepare();
  server = createServer(app.getRequestHandler());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const proxy = origin + '/api/magazine-pdf?' + new URLSearchParams({ url: pdf });
  const r = await fetch(proxy, { headers: { range: 'bytes=0-65535', 'accept-encoding': 'identity' }, signal: AbortSignal.timeout(30000) });
  assert.equal(r.status, 206);
  const bytes = Buffer.from(await r.arrayBuffer());
  assert.equal(bytes.length, 65536);
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  assert.match(r.headers.get('content-range'), /^bytes 0-65535\/\d+$/);
  assert.equal(r.headers.get('cache-control'), 'private, no-cache');
  console.log(JSON.stringify({ pdf, bytesTransferred: bytes.length, contentRange: r.headers.get('content-range'), linearizationHeaderFound: bytes.subarray(0, 1024).includes(Buffer.from('/Linearized')), cacheControl: r.headers.get('cache-control') }));
  const validator = r.headers.get('etag');
  if (validator) {
    const check = await fetch(proxy, { headers: { 'if-none-match': validator }, signal: AbortSignal.timeout(30000) });
    assert.equal(check.status, 304);
    assert.equal((await check.arrayBuffer()).byteLength, 0);
    console.log('PASS private conditional revalidation: HTTP 304, zero PDF bytes');
  }
  const tail = await fetch(proxy, { headers: { range: 'bytes=-65536' }, signal: AbortSignal.timeout(30000) });
  assert.equal(tail.status, 206);
  assert.equal((await tail.arrayBuffer()).byteLength, 65536);
  console.log('PASS suffix range:', tail.headers.get('content-range'));
  const local = await fetch(origin + '/magazines/sa-homeschooling-issue-1.pdf', { headers: { range: 'bytes=0-1023' } });
  assert.equal(local.status, 206);
  assert.equal((await local.arrayBuffer()).byteLength, 1024);
  console.log('PASS unchanged local historical PDF: HTTP 206, 1024 bytes');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await app.close();
}
