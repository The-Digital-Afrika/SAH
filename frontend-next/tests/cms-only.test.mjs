import { normalizeWordPressUrls } from "../lib/wordpress-media.mjs";
import { getWordPressConfig } from "../lib/wordpress-config.mjs";
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function cms(fetch, nodeEnv = 'development', env = {}) {
  const source = readFileSync(new URL('../lib/wordpress.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  vm.runInNewContext(compiled.outputText, {
    exports, fetch, URL, URLSearchParams, AbortSignal, Response,
    process: { env: { NODE_ENV: nodeEnv, ...env } }, console: { warn() {} },
    require(name) {
      if (name.endsWith("wordpress-media.mjs")) return { normalizeWordPressUrls };
    if (name.endsWith("wordpress-config.mjs")) return { getWordPressConfig };
      if (name === 'react') return { cache: fn => fn };
      if (name === 'next/cache') return { unstable_cache: fn => fn };
      if (name === '@/lib/wordpress-payload') return { prepareWordPressCacheValue: v => v, resolveWordPressCacheValue: async v => v };
      if (name === '@/lib/takeover') return { parseTakeoverConfig: () => null };
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  return exports;
}
const plain = value => JSON.parse(JSON.stringify(value));

test('production articles read current CMS author assignments and profile edits', async () => {
  let author = { id: 7, name: 'First author', description: 'Original bio' };
  const api = cms(async (url, options) => {
    assert.equal(options.cache, 'no-store');
    return Response.json([{ id: 1, slug: 'story', author: author.id, _embedded: { author: [author] } }]);
  }, 'production');
  assert.equal(api.getPostAuthor(await api.getPostBySlug('story')), 'First author');
  author = { ...author, description: 'Updated bio' };
  assert.equal(api.getPostAuthorProfile(await api.getPostBySlug('story')).description, 'Updated bio');
  author = { id: 8, name: 'Replacement author' };
  assert.equal(api.getPostAuthor(await api.getPostBySlug('story')), 'Replacement author');
});

test('article resolves a missing embedded author and survives an unavailable user endpoint', async () => {
  let unavailable = false;
  const api = cms(async url => {
    if (new URL(url).pathname.endsWith('/users/7')) {
      return unavailable ? new Response(null, { status: 401 }) : Response.json({ id: 7, name: 'CMS author', slug: 'cms-author' });
    }
    return Response.json([{ id: 1, slug: 'story', author: 7 }]);
  });
  const post = await api.getPostBySlug('story');
  assert.equal(api.getPostAuthor(post), 'CMS author');
  assert.equal(api.getPostAuthorSlug(post), 'cms-author');
  unavailable = true;
  assert.equal((await api.getPostBySlug('story')).id, 1);
});

test('saved magazine archive includes working PDFs and covers back to issue one', async () => {
  const api = cms(async () => Response.json([]));
  const archive = await api.getMagazinePosts();
  const urls = new Set();
  for (const issue of archive) {
    assert.ok(!urls.has(issue.pdfUrl), `Duplicate PDF: ${issue.pdfUrl}`);
    urls.add(issue.pdfUrl);
    if (issue.pdfUrl.startsWith('/magazines/')) {
      const pdf = readFileSync(new URL(`../public${issue.pdfUrl}`, import.meta.url));
      assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    }
    if (issue.coverImage?.src.startsWith('/magazine-covers/')) {
      assert.ok(readFileSync(new URL(`../public${issue.coverImage.src}`, import.meta.url)).length > 0);
    }
    assert.ok(await api.getMagazineBySlug(issue.slug));
  }
});

test('missing CMS article stays missing instead of showing an imported magazine', async () => {
  const api = cms(async () => Response.json([]));
  assert.equal(await api.getPostBySlug('sa-homeschooling-beyond-september-2026-issue-is-here'), null);
  assert.deepEqual(plain(await api.getPosts()), []);
  const archive = plain(await api.getMagazinePosts());
  assert.ok(archive.length >= 23);
  assert.ok(archive.some(issue => issue.pdfUrl === '/magazines/sa-homeschooling-issue-1.pdf'));
  assert.ok(archive.every(issue => !issue.sourcePost));
});

test('CMS outage returns empty lists and no saved article or category', async () => {
  const api = cms(async () => { throw new Error('CMS offline'); });
  assert.deepEqual(plain(await api.getPosts()), []);
  assert.deepEqual(plain(await api.getPaginatedPosts()), { posts: [], total: 0, totalPages: 0 });
  assert.equal(await api.getPostBySlug('sa-homeschooling-beyond-september-2026-issue-is-here'), null);
  assert.equal(await api.getCategoryBySlug('education'), null);
  assert.deepEqual(plain(await api.getCategories()), []);
  assert.deepEqual(plain(await api.getAdjacentPosts({ date: '2026-01-01', slug: 'test', id: 1 })), { previous: null, next: null });
});

test('uses published CMS results and pagination without adding imported content', async () => {
  const requests = [];
  const article = { id: 1, slug: 'cms-only-story' };
  const api = cms(async url => {
    requests.push(new URL(url));
    return Response.json([article], { headers: { 'x-wp-total': '1', 'x-wp-totalpages': '1' } });
  });
  const result = await api.getPaginatedPosts({ page: 1, perPage: 8 });
  assert.deepEqual(plain(result), { posts: [article], total: 1, totalPages: 1 });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].origin, 'https://homeandschool.co.za');
  assert.equal(requests[0].searchParams.get('status'), 'publish');
  assert.equal(requests[0].searchParams.get('per_page'), '8');
  assert.deepEqual(plain(await api.getPostBySlug(article.slug)), article);
});

test('offline search images cannot request the other environment’s WordPress media', () => {
  for (const staging of [false, true]) {
    const api = cms(() => { throw new Error('No network expected'); }, 'production', { NEXT_PUBLIC_STAGING: String(staging) });
    const post = host => ({ title: { rendered: 'Fixture' }, _embedded: { 'wp:featuredmedia': [{ source_url: `https://${host}/wordpress/wp-content/uploads/2026/11/fixture.jpg` }] } });
    const own = `${staging ? 'staging.' : ''}homeandschool.co.za`;
    const other = `${staging ? '' : 'staging.'}homeandschool.co.za`;
    assert.ok(api.getFeaturedImage(post(own)).src.includes(own));
    assert.equal(api.getFeaturedImage(post(other)).src, '/images/hero-placeholder.svg');
  }
});

test('exact local archive replacements remain discoverable magazine PDFs', () => {
  const api = cms(() => { throw new Error('No network expected'); });
  const legacy = JSON.parse(readFileSync(new URL('../data/legacy-magazine-posts.json', import.meta.url)));
  for (const post of legacy.filter(post => post.content.rendered.includes('/media-archive/cms-retirement/'))) {
    const issue = api.getMagazineIssueForPost(post);
    assert.ok(issue?.pdfUrl, post.slug);
    assert.doesNotMatch(api.getMagazineReaderUrl(issue), /cms\.homeandschool\.co\.za/);
  }
});
