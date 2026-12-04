import { normalizeWordPressUrls } from "../lib/wordpress-media.mjs";
import { getWordPressConfig } from "../lib/wordpress-config.mjs";
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import ts from 'typescript';

function route(file, { env = {}, fetch = () => { throw new Error('Network must not be used'); } } = {}) {
  class NextResponse extends Response {
    static json(value, init) { return new NextResponse(JSON.stringify(value), init); }
  }
  const exports = {};
  const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  vm.runInNewContext(outputText, { exports, URL, Headers, fetch, process: { env }, require(name) {
      if (name.endsWith("wordpress-media.mjs")) return { normalizeWordPressUrls };
    if (name.endsWith("wordpress-config.mjs")) return { getWordPressConfig };
    assert.equal(name, 'next/server');
    return { NextResponse };
  } });
  return exports;
}
const pdfRoute = 'app/api/magazine-pdf/route.ts';
const request = (url, range) => ({ nextUrl: new URL('https://homeandschool.co.za/api/magazine-pdf?url=' + encodeURIComponent(url)), headers: new Headers(range ? { range } : {}) });

test('ads.txt remains available with all upstream hosting offline', async () => {
  const r = await route('app/ads.txt/route.ts').GET();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(await r.text(), 'google.com, pub-7390494468865717, DIRECT, f08c47fec0942fa0\n');
});

test('PDF handler refuses both retired domains without contacting them', async () => {
  const api = route(pdfRoute);
  for (const host of ['sahomeschooling.com', 'www.sahomeschooling.com']) {
    assert.equal((await api.GET(request(`https://${host}/wp-content/uploads/2026/11/issue.pdf`))).status, 400);
  }
});

test('production PDF uses current CMS and preserves streaming range responses', async () => {
  const url = 'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/issue.pdf';
  const api = route(pdfRoute, { fetch: async (source, options) => {
    assert.equal(source, url);
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.get('range'), 'bytes=0-4');
    return new Response('%PDF-', { status: 206, headers: { 'content-type': 'application/pdf', 'content-range': 'bytes 0-4/100', 'content-length': '5' } });
  } });
  const r = await api.GET(request(url, 'bytes=0-4'));
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), 'bytes 0-4/100');
  assert.equal(await r.text(), '%PDF-');
});

test('staging PDF uses its own WordPress and never falls back to production', async () => {
  const url = 'https://staging.homeandschool.co.za/wordpress/wp-content/uploads/2026/11/issue.pdf';
  const api = route(pdfRoute, { env: { NEXT_PUBLIC_STAGING: 'true' }, fetch: async source => {
    assert.equal(source, url);
    return new Response('%PDF-', { headers: { 'content-type': 'application/pdf' } });
  } });
  assert.equal((await api.GET(request(url))).status, 200);
  assert.equal((await api.GET(request(url.replace('staging.homeandschool.co.za/wordpress', 'cms.homeandschool.co.za')))).status, 400);
  assert.equal((await route(pdfRoute).GET(request(url))).status, 400);
});

test('PDF handler honors the configured current CMS path and rejects unsafe URLs', async () => {
  const api = route(pdfRoute, { env: { NEXT_PUBLIC_WP_API_URL: 'https://staging.homeandschool.co.za/wordpress/wp-json' }, fetch: async () => new Response('%PDF-', { headers: { 'content-type': 'application/pdf' } }) });
  assert.equal((await api.GET(request('https://staging.homeandschool.co.za/wordpress/wp-content/uploads/2026/11/issue.pdf'))).status, 200);
  const productionUrl = 'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/issue.pdf';
  const production = route(pdfRoute, {
    env: { NEXT_PUBLIC_WP_API_URL: 'https://homeandschool.co.za/wordpress/wp-json' },
    fetch: async (url, options) => {
      assert.equal(url, productionUrl);
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.headers.get('range'), 'bytes=0-4');
      return new Response('%PDF-', { status: 206, headers: { 'content-range': 'bytes 0-4/100', 'content-type': 'application/pdf' } });
    },
  });
  const streamed = await production.GET(request(productionUrl, 'bytes=0-4'));
  assert.equal(streamed.status, 206);
  assert.equal(streamed.headers.get('content-range'), 'bytes 0-4/100');
  assert.equal(await streamed.text(), '%PDF-');
  // Neither deployment may contact another origin or a different upload root.
  for (const url of [
    'https://staging.homeandschool.co.za/wordpress/wp-content/uploads/2026/11/issue.pdf',
    'https://cms.homeandschool.co.za/wp-content/uploads/2026/11/issue.pdf',
    'https://homeandschool.co.za/wp-content/uploads/2026/11/issue.pdf',
    'https://sahomeschooling.com/wordpress/wp-content/uploads/2026/11/issue.pdf',
    'https://www.sahomeschooling.com/wordpress/wp-content/uploads/2026/11/issue.pdf',
    'https://homeandschool.co.za:8443/wordpress/wp-content/uploads/2026/11/issue.pdf',
    'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/%2e%2e/issue.pdf',
  ]) assert.equal((await production.GET(request(url))).status, 400);
  assert.equal((await api.GET(request(productionUrl))).status, 400);
  assert.throws(() => route(pdfRoute, { env: { NEXT_PUBLIC_WP_API_URL: 'https://sahomeschooling.com/wp-json' } }), /WordPress API/);
  for (const url of [
    'http://cms.homeandschool.co.za/wp-content/uploads/2026/11/issue.pdf',
    'https://cms.homeandschool.co.za/wp-content/uploads/2026/11/issue.pdf?redirect=1',
    'https://user:pass@cms.homeandschool.co.za/wp-content/uploads/2026/11/issue.pdf',
    'https://cms.homeandschool.co.za/wp-content/uploads/2026/11/file.html',
  ]) assert.equal((await route(pdfRoute).GET(request(url))).status, 400);
});

test('image configuration does not trust the retired website', () => {
  const config = readFileSync(new URL('../next.config.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(config, /hostname:\s*"(?:www\.)?sahomeschooling\.com"/);
  assert.doesNotMatch(config, /hostname:\s*"(?:staging-)?cms\.homeandschool\.co\.za"/);
  assert.match(config, /wordpress.mediaBaseUrl/);
});

test('Ad Manager site targeting retains both compatibility values pending campaign review', () => {
  const source = readFileSync(new URL('../components/GoogleAdUnit.tsx', import.meta.url), 'utf8');
  assert.match(source, /site: \["homeandschool\.co\.za", "sahomeschooling\.com"\]/);
});

test('the deployed offline search index has no retired-host URLs', () => {
  const index = readFileSync(new URL('../data/search-posts.json', import.meta.url), 'utf8').replaceAll('\\/', '/');
  assert.doesNotMatch(index, /https?:\/\/(?:www\.)?sahomeschooling\.com\b/i);
});

test('historical media is migrated and the exact local copies remain self-contained', () => {
  for (const file of ['wp-fallback-posts.json', 'legacy-magazine-posts.json']) {
    const text = readFileSync(new URL('../data/' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /sahomeschooling\.com[\\/]+wp-content/i, file);
  }
  const manifest = JSON.parse(readFileSync(new URL('../docs/audits/local-media.json', import.meta.url), 'utf8'));
  for (const [url, record] of Object.entries(manifest.results)) {
    const bytes = readFileSync(new URL('../public' + url, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), record.sha256, url);
  }
});

test('PDF streams the first bytes before the upstream document finishes and propagates cancellation', async () => {
  const url = 'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/issue.pdf';
  let canceled = false;
  const controller = new AbortController();
  const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('%PDF-')); }, cancel() { canceled = true; } });
  const api = route(pdfRoute, { fetch: async (_, options) => {
    assert.equal(options.signal, controller.signal);
    assert.equal(options.headers.get('accept-encoding'), 'identity');
    assert.equal(options.headers.has('authorization'), false);
    assert.equal(options.headers.has('cookie'), false);
    return new Response(stream, { headers: { 'content-type': 'application/pdf', 'accept-ranges': 'bytes', etag: '"issue-v1"' } });
  } });
  const input = { ...request(url), signal: controller.signal };
  const r = await api.GET(input);
  const reader = r.body.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value), '%PDF-');
  assert.equal(r.headers.get('cache-control'), 'private, no-cache');
  assert.equal(r.headers.get('etag'), '"issue-v1"');
  await reader.cancel();
  assert.equal(canceled, true);
});

test('PDF browser revalidation preserves validators and If-Range without shared caching', async () => {
  const url = 'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/issue.pdf';
  const input = request(url);
  input.headers.set('if-none-match', '"issue-v1"');
  const api = route(pdfRoute, { fetch: async (_, options) => {
    assert.equal(options.headers.get('if-none-match'), '"issue-v1"');
    return new Response(null, { status: 304, headers: { etag: '"issue-v1"' } });
  } });
  const r = await api.GET(input);
  assert.equal(r.status, 304);
  assert.equal(await r.text(), '');
  assert.equal(r.headers.get('cache-control'), 'private, no-cache');
  const ranged = request(url, 'bytes=0-4');
  ranged.headers.set('if-range', '"issue-v1"');
  ranged.headers.set('cookie', 'session=private');
  const response = await route(pdfRoute, { fetch: async (_, options) => {
    assert.equal(options.headers.get('if-range'), '"issue-v1"');
    assert.equal(options.headers.has('cookie'), false);
    return new Response('%PDF-', { status: 206, headers: { 'content-type': 'application/pdf', 'content-range': 'bytes 0-4/100' } });
  } }).GET(ranged);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const noStore = await route(pdfRoute, { fetch: async () => new Response('%PDF-', { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store' } }) }).GET(request(url));
  assert.equal(noStore.headers.get('cache-control'), 'private, no-store');
});

test('invalid PDF ranges are rejected before any upstream request', async () => {
  const url = 'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/issue.pdf';
  for (const range of ['bytes=4-0', 'bytes=-0', 'bytes=-', 'items=0-4', 'bytes=0-4,8-9', 'bytes=9007199254740992-']) {
    assert.equal((await route(pdfRoute).GET(request(url, range))).status, 416);
  }
});

test('PDF proxy preserves upstream 416 and handles missing, forbidden and unreachable files', async () => {
  const url = 'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/issue.pdf';
  for (const status of [401, 403, 404, 416, 500]) {
    const r = await route(pdfRoute, { fetch: async () => new Response('failure', { status, headers: { 'content-range': 'bytes */100' } }) }).GET(request(url, 'bytes=100-'));
    assert.equal(r.status, status);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    if (status === 416) assert.equal(r.headers.get('content-range'), 'bytes */100');
  }
  const failed = await route(pdfRoute, { fetch: async () => { throw new Error('Redirect refused or network offline'); } }).GET(request(url));
  assert.equal(failed.status, 502);
});

test('PDF proxy refuses HTML, compressed range bodies and malformed partial responses', async () => {
  const url = 'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/issue.pdf';
  for (const headers of [
    { 'content-type': 'text/html', 'content-range': 'bytes 0-4/100' },
    { 'content-type': 'application/pdf', 'content-encoding': 'gzip', 'content-range': 'bytes 0-4/100' },
    { 'content-type': 'application/pdf' },
    { 'content-type': 'application/pdf', 'content-range': 'bytes 9-0/100' },
    { 'content-type': 'application/pdf', 'content-range': 'bytes 0-100/100' },
  ]) {
    const r = await route(pdfRoute, { fetch: async () => new Response('wrong', { status: 206, headers }) }).GET(request(url, 'bytes=0-4'));
    assert.equal(r.status, 502);
  }
  const full = await route(pdfRoute, { fetch: async () => new Response('%PDF-', { headers: { 'content-type': 'application/pdf' } }) }).GET(request(url, 'bytes=0-4'));
  assert.equal(full.status, 200, 'servers ignoring ranges must remain streamable');
  assert.equal(full.headers.has('accept-ranges'), false, 'do not invent upstream range support');
});
