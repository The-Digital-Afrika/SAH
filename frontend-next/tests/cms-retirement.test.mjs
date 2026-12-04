import { normalizeWordPressUrls } from "../lib/wordpress-media.mjs";
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as crypto from 'node:crypto';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { getWordPressConfig } from '../lib/wordpress-config.mjs';

function load(file, env, dependencies = {}, fetch = () => { throw new Error('Unexpected network request'); }) {
  class NextResponse extends Response {
    static json(value, init) { return new NextResponse(JSON.stringify(value), init); }
    static redirect(url) { return new NextResponse(null, { status: 307, headers: { location: String(url) } }); }
  }
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  vm.runInNewContext(outputText, { exports, URL, Buffer, Response, AbortSignal, process: { env }, fetch, require(name) {
    if (name.endsWith('wordpress-media.mjs')) return { normalizeWordPressUrls };
    if (name.endsWith('wordpress-config.mjs')) return { getWordPressConfig };
    if (name === 'next/server') return { NextResponse };
    if (name === 'node:crypto') return crypto;
    if (name === 'server-only') return {};
    if (dependencies[name]) return dependencies[name];
    throw new Error('Unexpected import: ' + name);
  } });
  return exports;
}

test('current environment configuration preserves installation paths and rejects retired, mixed and unsafe configuration', () => {
  for (const staging of [false, true]) {
    const env = { NEXT_PUBLIC_STAGING: String(staging) };
    const config = getWordPressConfig(env);
    const origin = `https://${staging ? 'staging.' : ''}homeandschool.co.za`;
    assert.equal(config.wordpressApiUrl, origin + '/wordpress/wp-json');
    assert.equal(config.mediaBaseUrl, origin + '/wordpress/wp-content/uploads/');
    assert.equal(config.commentUrl, origin + '/wordpress/wp-comments-post.php');
    for (const value of ['https://cms.homeandschool.co.za/wp-json', 'https://staging-cms.homeandschool.co.za/wp-json', 'https://127.0.0.1/wordpress/wp-json', origin + '/wp-json', origin + '/wordpress/wp-json?redirect=x', origin.replace('https:', 'http:') + '/wordpress/wp-json', `https://${staging ? '' : 'staging.'}homeandschool.co.za/wordpress/wp-json`]) {
      assert.throws(() => getWordPressConfig({ ...env, NEXT_PUBLIC_WP_API_URL: value }), /WordPress API/);
    }
    assert.throws(() => getWordPressConfig({ ...env, NEXT_PUBLIC_SITE_URL: `https://${staging ? '' : 'staging.'}homeandschool.co.za` }), /environments must match/);
  }
});

test('authenticated preview reads only the selected current installation, retains autosaves, and forbids redirects and caching', async () => {
  for (const staging of [false, true]) {
    const env = { NEXT_PUBLIC_STAGING: String(staging), WP_PREVIEW_USERNAME: 'mock-user', WP_PREVIEW_APP_PASSWORD: 'mock-password' };
    const requests = [];
    const api = load('lib/wordpress-preview.ts', env, {}, async (input, options) => {
      const url = new URL(input); requests.push(url);
      assert.equal(url.origin, getWordPressConfig(env).siteUrl);
      assert.match(url.pathname, /^\/wordpress\/wp-json\/wp\/v2\/posts\/42/);
      assert.equal(url.searchParams.get('context'), 'edit');
      assert.equal(options.redirect, 'error'); assert.equal(options.cache, 'no-store');
      assert.equal(options.headers.Authorization, 'Basic ' + Buffer.from('mock-user:mock-password').toString('base64'));
      return Response.json(url.pathname.endsWith('/autosaves') ? [{ modified: '2026-12-03', title: { raw: 'Latest draft' } }] : { id: 42, title: { raw: 'Saved draft' } });
    });
    assert.equal((await api.getWordPressPreviewPost(42)).title.rendered, 'Latest draft');
    assert.equal(requests.length, 2);
    await assert.rejects(api.getWordPressPreviewPost(-1), /Invalid/);
  }
});

test('signed preview links redirect within their environment and reject forged and expired signatures', async () => {
  for (const staging of [false, true]) {
    let enables = 0;
    const env = { NEXT_PUBLIC_STAGING: String(staging), WP_PREVIEW_SECRET: 'mock-secret' };
    const api = load('app/api/wordpress/preview/route.ts', env, { 'next/headers': { draftMode: async () => ({ enable() { enables++; } }) } });
    const expires = String(Math.floor(Date.now() / 1000) + 120);
    const url = new URL(getWordPressConfig(env).siteUrl + '/api/wordpress/preview');
    url.search = new URLSearchParams({ post_id: '42', expires, signature: crypto.createHmac('sha256', env.WP_PREVIEW_SECRET).update(`42:${expires}`).digest('hex') });
    const response = await api.GET({ nextUrl: url });
    assert.equal(response.status, 307); assert.equal(enables, 1);
    const destination = new URL(response.headers.get('location'));
    assert.equal(destination.origin, getWordPressConfig(env).siteUrl);
    assert.equal(destination.pathname, '/preview/42');
    assert.equal(destination.searchParams.get('token'), crypto.createHmac('sha256', env.WP_PREVIEW_SECRET).update(`preview:42:${expires}`).digest('hex'));
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    url.searchParams.set('signature', '0'.repeat(64));
    assert.equal((await api.GET({ nextUrl: url })).status, 401);
    url.searchParams.set('expires', '1');
    assert.equal((await api.GET({ nextUrl: url })).status, 401); assert.equal(enables, 1);
  }
});

test('publishing and unpublishing retain authenticated tag and article invalidation without calling a deploy service', async () => {
  const paths = [], tags = [];
  const api = load('app/api/wordpress/deploy/route.ts', { WORDPRESS_WEBHOOK_SECRET: 'mock-secret' }, {
    '@/lib/category-path': { getCategoryPath: slug => '/' + slug },
    'next/cache': { revalidatePath: (...args) => paths.push(args), revalidateTag: (...args) => tags.push(args) },
  });
  const req = secret => ({ nextUrl: new URL('https://homeandschool.co.za/api/wordpress/deploy'), headers: new Headers({ 'x-wordpress-webhook-secret': secret }), json: async () => ({ slug: 'new-magazine', status: 'draft', categories: ['education'] }) });
  assert.equal((await api.POST(req('wrong'))).status, 401); assert.equal(tags.length, 0);
  assert.equal((await api.POST(req('mock-secret'))).status, 200);
  assert.deepEqual(tags.map(args => args[0]), ['wordpress-json', 'wordpress-paginated']);
  assert.ok(paths.some(args => args[0] === '/magazines'));
  assert.ok(paths.some(args => args[0] === '/[section]/[slug]' && args[1] === 'page'));
});

test('health checks use the selected installation and preserve authentication failures', async () => {
  for (const staging of [false, true]) {
    const env = { NEXT_PUBLIC_STAGING: String(staging) };
    const api = load('app/api/wordpress/health/route.ts', env, {}, async (url, options) => {
      assert.ok(url.startsWith(getWordPressConfig(env).wordpressApiUrl + '/wp/v2/posts?'));
      assert.equal(options.redirect, 'error'); assert.equal(options.cache, 'no-store');
      return Response.json({ code: 'rest_forbidden' }, { status: 401 });
    });
    const result = await api.GET();
    assert.equal((await result.json()).ok, false);
  }
});

test('comments retain staging restrictions and production installation path', async () => {
  for (const staging of [false, true]) {
    let calls = 0;
    const api = load('app/api/comments/route.ts', { NEXT_PUBLIC_STAGING: String(staging) }, {
      '@/lib/comment-submission': { submitComment: async (_request, config) => {
        calls++;
        assert.equal(config.wordpressOrigin, 'https://homeandschool.co.za/wordpress');
        return Response.json({ submitted: true });
      } },
    });
    assert.equal((await api.POST(new Request('https://homeandschool.co.za/api/comments', { method: 'POST' }))).status, staging ? 403 : 200);
    assert.equal(calls, staging ? 0 : 1);
  }
});

test('all retired media mappings are verified or exact local copies, and archived snapshots contain no retired URLs', () => {
  const report = JSON.parse(readFileSync(new URL('../docs/audits/cms-retirement-media.json', import.meta.url)));
  const mapping = JSON.parse(readFileSync(new URL('../data/verified-cms-media.json', import.meta.url)));
  for (const row of report.results.filter(row => row.destination)) {
    if (row.localUrl) {
      const bytes = readFileSync(new URL('../public' + row.localUrl, import.meta.url));
      assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), row.sha256);
      assert.equal(mapping[row.source], row.localUrl);
    } else { assert.equal(row.verified, true, row.source); assert.equal(mapping[row.source], row.destination); }
  }
  for (const file of report.files) assert.doesNotMatch(readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\\/', '/'), /https?:\/\/(?:staging-)?cms\.homeandschool\.co\.za\b/);
});

test('runtime media normalization uses verified destinations only, preserves input objects and never moves production URLs into staging', () => {
  const source = 'https://cms.homeandschool.co.za/wp-content/uploads/2026/11/Youtube-Logo-pink-scaled.png';
  const data = { content: `<img src="${source}">`, api: 'https://cms.homeandschool.co.za/wp-json/wp/v2/posts' };
  const result = normalizeWordPressUrls(data, {});
  assert.match(result.content, /src="\/media-archive\/cms-retirement\/Youtube-Logo-pink-scaled.png"/);
  assert.equal(result.api, 'https://homeandschool.co.za/wordpress/wp-json/wp/v2/posts');
  assert.ok(data.content.includes(source));
  assert.deepEqual(normalizeWordPressUrls(data, { NEXT_PUBLIC_STAGING: 'true' }), data);
  assert.equal(normalizeWordPressUrls('https://cms.homeandschool.co.za/wp-content/uploads/2099/01/unverified.pdf', {}), 'https://cms.homeandschool.co.za/wp-content/uploads/2099/01/unverified.pdf');
});
