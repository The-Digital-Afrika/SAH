import { normalizeWordPressUrls } from "../lib/wordpress-media.mjs";
import { getWordPressConfig } from "../lib/wordpress-config.mjs";
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../lib/wordpress.ts', import.meta.url), 'utf8');
const fixture = JSON.parse(readFileSync(new URL('../data/search-posts.json', import.meta.url), 'utf8')).slice(0, 40);
const plain = value => JSON.parse(JSON.stringify(value));
function compile(text, imports, globals = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX } });
  vm.runInNewContext(outputText, { exports, require: imports, URL, AbortSignal, TextEncoder, process: { env: { NODE_ENV: 'production' } }, console: { warn() {} }, ...globals });
  return exports;
}
const payload = compile(readFileSync(new URL('../lib/wordpress-payload.ts', import.meta.url), 'utf8'), () => { throw new Error('Unexpected import'); });

function harness({ code = source, posts = fixture, fetchOverride } = {}) {
  let render = new Map();
  const stores = [], registrations = [], requests = [], cacheReads = [];
  const fetch = async (input, options) => {
    const url = new URL(input);
    requests.push(url);
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers.authorization, undefined);
    if (fetchOverride) return fetchOverride(url, options);
    if (url.pathname.endsWith('/categories')) return Response.json([{ id: 16, slug: 'newspack-featured', name: 'Education' }]);
    if (url.pathname.endsWith('/posts')) return Response.json(posts, { headers: { 'x-wp-total': '80', 'x-wp-totalpages': '2' } });
    return Response.json([]);
  };
  const api = compile(code, name => {
    if (name.endsWith("wordpress-media.mjs")) return { normalizeWordPressUrls };
    if (name.endsWith("wordpress-config.mjs")) return { getWordPressConfig };
    if (name === 'react') return { cache: fn => {
      const token = {};
      return (...args) => {
        if (!render.has(token)) render.set(token, new Map());
        const entries = render.get(token), key = JSON.stringify(args);
        if (!entries.has(key)) entries.set(key, fn(...args));
        return entries.get(key);
      };
    } };
    if (name === 'next/cache') return { unstable_cache: (fn, keys, options) => {
      const entries = new Map(); stores.push(entries); registrations.push(options);
      return async (...args) => {
        cacheReads.push(args);
        const key = JSON.stringify(args);
        if (!entries.has(key)) entries.set(key, await fn(...args));
        return entries.get(key);
      };
    } };
    if (name === '@/lib/wordpress-payload') return payload;
    if (name === '@/lib/takeover') return { parseTakeoverConfig: () => undefined };
    throw new Error('Unexpected import ' + name);
  }, { fetch });
  return { api, requests, registrations, cacheReads, nextRender() { render = new Map(); }, invalidate() { stores.forEach(store => store.clear()); render = new Map(); }, stores };
}

test('metadata and category rendering reuse completed requests; page and category stay in cache keys', async () => {
  const h = harness();
  await h.api.getCategoryBySlug('education');
  await h.api.getPostsByCategory('education', 1, 40);
  await h.api.getPostsByCategory('education', 1, 40);
  assert.equal(h.requests.length, 2);
  assert.equal(h.cacheReads.length, 2);
  h.nextRender();
  await h.api.getPostsByCategory('education', 1, 40);
  assert.equal(h.requests.length, 2, 'warm render must use persistent data cache');
  await h.api.getPostsByCategory('education', 2, 40);
  assert.equal(h.requests.at(-1).searchParams.get('page'), '2');
  assert.equal(h.requests.at(-1).searchParams.get('categories'), '16');
  await h.api.getCategoryBySlug('cooking-bonding');
  assert.equal(h.requests.at(-1).searchParams.get('slug'), 'cooking-and-bonding');
  assert.ok(h.registrations.every(options => options.revalidate === 3600));
  assert.deepEqual(plain(h.registrations.flatMap(options => options.tags)), ['wordpress-json', 'wordpress-paginated']);
  h.invalidate();
  const before = h.requests.length;
  await h.api.getPostsByCategory('education', 1, 40);
  assert.equal(h.requests.length, before + 2, 'webhook tag invalidation must allow fresh data');
});

test('failed public responses do not become persistent empty category results', async () => {
  let restricted = true;
  const h = harness({ fetchOverride: async () => restricted ? Response.json({ error: 'Restricted' }, { status: 401 }) : Response.json([{ id: 16, slug: 'education', name: 'Education' }]) });
  assert.equal(await h.api.getCategoryBySlug('education'), null);
  assert.ok(h.stores.every(store => store.size === 0));
  h.nextRender(); restricted = false;
  assert.equal((await h.api.getCategoryBySlug('education')).id, 16);
  assert.equal(h.requests.length, 2);
});

test('category projection preserves every card field and magazine reader metadata', async t => {
  const h = harness();
  const before = { posts: fixture, total: 80, totalPages: 2 };
  const after = h.api.compactCategoryListing(before);
  for (let i = 0; i < fixture.length; i++) {
    for (const name of ['getPostTitle', 'getPostExcerpt', 'getArticleImage', 'getPostAuthor', 'getPostCategories', 'isMagazineArticle']) {
      assert.deepEqual(plain(h.api[name](after.posts[i])), plain(h.api[name](before.posts[i])), name);
    }
    if (h.api.isMagazineArticle(before.posts[i])) assert.equal(after.posts[i].content.rendered, before.posts[i].content.rendered);
  }
  const fullBytes = Buffer.byteLength(JSON.stringify(payload.prepareWordPressCacheValue(before)));
  const summaryBytes = Buffer.byteLength(JSON.stringify(payload.prepareWordPressCacheValue(after)));
  assert.equal(payload.prepareWordPressCacheValue(after).cacheable, true);
  assert.ok(summaryBytes < fullBytes);
  t.diagnostic(`Saved 40-post fixture: cache JSON ${fullBytes} -> ${summaryBytes} bytes (not production TTFB).`);
  const article = await h.api.getPostBySlug(fixture[0].slug);
  assert.equal(article.content.rendered, fixture[0].content.rendered, 'article reads must retain full bodies');
});

test('oversized ordinary category bodies fit the cache after projection without duplicate upstream loads', async () => {
  const posts = fixture.slice(0, 1).map(post => ({ ...post, slug: 'ordinary-story', title: { rendered: 'Story' }, excerpt: { rendered: 'Same visible excerpt.' }, content: { rendered: 'Long article text. '.repeat(180000) } }));
  const h = harness({ posts });
  assert.equal(payload.prepareWordPressCacheValue({ posts }).cacheable, false);
  await h.api.getPostsByCategory('education', 1, 40);
  assert.equal(h.requests.length, 2);
  h.nextRender();
  await h.api.getPostsByCategory('education', 1, 40);
  assert.equal(h.requests.length, 2);
});

test('an oversized unprojected public response is loaded only once per render and keeps its full body', async () => {
  const posts = fixture.slice(0, 1).map(post => ({ ...post, content: { rendered: 'Full body. '.repeat(300000) } }));
  const h = harness({ posts });
  const first = await h.api.getPaginatedPosts({ perPage: 40 });
  assert.equal(first.posts[0].content.rendered, posts[0].content.rendered);
  assert.equal(h.requests.length, 1, 'a cache-size marker must not trigger a second cold fetch');
  h.nextRender();
  await h.api.getPaginatedPosts({ perPage: 40 });
  assert.equal(h.requests.length, 2, 'uncacheable content remains fresh on the next request');
});

test('independent sidebar and magazine requests start before category lookup completes', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const h = harness({ fetchOverride: async url => {
    if (url.pathname.endsWith('/categories')) { await gate; return Response.json([{ id: 16, slug: 'education', name: 'Education' }]); }
    if (url.pathname.endsWith('/posts')) return Response.json(fixture.slice(0, 1));
    return Response.json([]);
  } });
  const work = h.api.getCategoryPageData('education', 1, 40);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(h.requests.some(url => url.searchParams.get('per_page') === '5'));
  assert.ok(h.requests.some(url => url.pathname.endsWith('/pages')));
  release(); await work;
  const count = h.requests.length;
  await h.api.getMagazinePosts(); await h.api.getLatestMagazine(); await h.api.getPosts({ perPage: 5 });
  assert.equal(h.requests.length, count, 'child components must reuse prefetched data');
});

test('pagination sanitizes malformed values without discarding valid query pages', () => {
  const { pageNumber } = compile(readFileSync(new URL('../lib/pagination.ts', import.meta.url), 'utf8'), require);
  for (const value of [undefined, '0', '-1', 'NaN', '2.5', 'Infinity', '9007199254740992']) assert.equal(pageNumber(value), 1);
  assert.equal(pageNumber('2'), 2); assert.equal(pageNumber(['3', '4']), 3);
});

test('production and staging deliver images directly without allowing private-IP optimization', () => {
  const configSource = readFileSync(new URL('../next.config.ts', import.meta.url), 'utf8');
  for (const staging of ['false', 'true']) {
    const config = compile(configSource, name => name.endsWith("wordpress-config.mjs") ? { getWordPressConfig } : require(name), { __dirname: new URL('..', import.meta.url).pathname, process: { env: { NEXT_PUBLIC_STAGING: staging } } }).default;
    assert.equal(config.images.unoptimized, true);
    assert.notEqual(config.images.dangerouslyAllowLocalIP, true);
    const { props } = require('next/image').getImageProps({ src: 'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/fixture.jpg', alt: 'Fixture', width: 1200, height: 800, sizes: '100vw', unoptimized: config.images.unoptimized });
    assert.equal(props.src, 'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/fixture.jpg');
    assert.equal(props.srcSet, undefined);
    assert.ok(config.images.remotePatterns.every(pattern => !pattern.hostname.includes('sahomeschooling.com')));
  }
});

test('More Stories shares candidate queries without changing order or excluded articles', async () => {
  const calls = [];
  const candidates = Array.from({ length: 120 }, (_, i) => ({ id: i + 1 }));
  const { default: MoreStories } = compile(readFileSync(new URL('../components/MoreStories.tsx', import.meta.url), 'utf8'), name => {
    if (name === 'react/jsx-runtime') return require(name);
    if (name === '@/lib/wordpress') return { getPosts: async options => {
      calls.push(options);
      return candidates.filter(post => !options.exclude?.includes(post.id)).slice(0, options.perPage);
    } };
    return { default: {} };
  });
  for (const exclude of [[1, 3, 7], [20, 21, 22]]) {
    const count = 40 - exclude.length;
    const tree = await MoreStories({ exclude, count });
    const rendered = tree.props.children[1].props.children.map(element => element.props.post.id);
    assert.deepEqual(plain(rendered), candidates.filter(post => !exclude.includes(post.id)).slice(0, count).map(post => post.id));
    assert.deepEqual(plain(calls.at(-1)), { perPage: 40 });
  }
  await MoreStories({ exclude: Array.from({ length: 100 }, (_, i) => i + 1), count: 20 });
  assert.equal(calls.at(-1).exclude.length, 100, 'large exclusion lists must retain server filtering');
});

test('missing optional magazine page is cached, never falls back to a trashed ID, and supports a future publication', async () => {
  const legacy = JSON.parse(readFileSync(new URL('../data/legacy-magazine-posts.json', import.meta.url), 'utf8'));
  let page = null;
  const h = harness({ fetchOverride: async url => {
    assert.notEqual(url.pathname.split('/').pop(), '1788');
    if (url.pathname.endsWith('/pages')) {
      assert.equal(url.searchParams.get('status'), 'publish');
      assert.equal(url.searchParams.get('_fields'), 'id,slug,content');
      assert.equal(url.searchParams.has('_embed'), false);
      return Response.json(page ? [page] : []);
    }
    return Response.json([]);
  } });
  const historical = plain(await h.api.getMagazinePosts());
  h.nextRender(); await h.api.getMagazinePosts();
  assert.equal(h.requests.filter(url => url.pathname.endsWith('/pages')).length, 1);
  page = { id: 9999, slug: 'magazine', content: legacy[0].content };
  h.invalidate();
  const next = await h.api.getMagazinePosts();
  const pdf = h.api.getMagazineIssueForPost(legacy[0]).pdfUrl;
  assert.ok(next.some(issue => issue.pdfUrl === pdf), 'future published magazine page must be discoverable after invalidation');
  for (const issue of historical) assert.deepEqual(plain(next.find(item => item.pdfUrl === issue.pdfUrl)), issue, 'local historical issues must remain byte-for-byte equivalent');
});

test('magazine searches retain both terms and all pages; publication invalidation reveals a new issue', async () => {
  const rows = Array.from({ length: 101 }, (_, i) => ({ ...fixture[0], id: 8000 + i, slug: `magazine-volume-${i}`, date: '2026-11-01T10:00:00', title: { rendered: `Magazine volume ${i}` }, excerpt: { rendered: `Editorial description ${i}` }, content: { rendered: `<p><a href="https://homeandschool.co.za/wordpress/wp-content/uploads/2026/11/magazine-volume-${i}.pdf">Read magazine</a></p>` } }));
  const h = harness({ fetchOverride: async url => {
    if (!url.pathname.endsWith('/posts')) return Response.json([]);
    assert.equal(url.searchParams.get('status'), 'publish');
    assert.equal(url.searchParams.get('_embed'), 'wp:featuredmedia');
    assert.ok(url.searchParams.get('_fields').split(',').includes('content'));
    assert.ok(!url.searchParams.get('_fields').split(',').includes('meta'));
    const data = url.searchParams.get('search') === 'issue' ? rows.slice(0, 1) : rows;
    const page = Number(url.searchParams.get('page'));
    return Response.json(data.slice((page - 1) * 100, page * 100), { headers: { 'x-wp-total': String(data.length), 'x-wp-totalpages': String(Math.ceil(data.length / 100)) } });
  } });
  const initial = await h.api.getMagazinePosts();
  assert.equal(initial.filter(issue => issue.sourcePost).length, 101);
  assert.ok(h.requests.some(url => url.searchParams.get('search') === 'issue'));
  assert.ok(h.requests.some(url => url.searchParams.get('page') === '2'));
  const published = { ...rows[0], id: 99999, slug: 'fresh-magazine', date: '2026-12-03T10:00:00', title: { rendered: 'Newly published magazine' }, content: { rendered: '<a href="https://homeandschool.co.za/wordpress/wp-content/uploads/2026/12/fresh-magazine.pdf">Read magazine</a>' } };
  rows.unshift(published);
  const invalidated = [], paths = [];
  const webhook = compile(readFileSync(new URL('../app/api/wordpress/deploy/route.ts', import.meta.url), 'utf8'), name => {
    if (name === '@/lib/category-path') return { getCategoryPath: slug => '/' + slug };
    if (name === 'next/server') return { NextResponse: { json: (value, options) => Response.json(value, options) } };
    if (name === 'next/cache') return {
      revalidateTag: (tag, options) => {
        invalidated.push([tag, options]);
        h.registrations.forEach((registration, i) => { if (registration.tags.includes(tag)) h.stores[i].clear(); });
      },
      revalidatePath: path => paths.push(path),
    };
    throw new Error(name);
  }, { process: { env: { WORDPRESS_WEBHOOK_SECRET: 'test-only-secret' } } });
  const input = secret => ({ headers: new Headers({ 'x-wordpress-webhook-secret': secret }), nextUrl: new URL('https://homeandschool.co.za/api/wordpress/deploy'), json: async () => ({ slug: published.slug }) });
  assert.equal((await webhook.POST(input('wrong'))).status, 401);
  assert.equal(invalidated.length, 0);
  assert.equal((await webhook.POST(input('test-only-secret'))).status, 200);
  assert.deepEqual(plain(invalidated), [['wordpress-json', { expire: 0 }], ['wordpress-paginated', { expire: 0 }]]);
  assert.ok(paths.includes('/magazines'));
  h.nextRender();
  const fresh = await h.api.getMagazinePosts();
  assert.equal(fresh[0].sourcePost.id, 99999);
  assert.equal(fresh[0].date, published.date);
  assert.equal(fresh[0].pdfUrl, 'https://homeandschool.co.za/wordpress/wp-content/uploads/2026/12/fresh-magazine.pdf');
  for (const previous of initial) assert.ok(fresh.some(issue => issue.pdfUrl === previous.pdfUrl));
});

test('unavailable optional magazine data cannot hold category articles open', async () => {
  let release;
  const optional = new Promise(resolve => { release = resolve; });
  const h = harness({ fetchOverride: async url => {
    if (url.pathname.endsWith('/pages')) { await optional; return Response.json([]); }
    if (url.pathname.endsWith('/categories')) return Response.json([{ id: 16, slug: 'education', name: 'Education' }]);
    if (url.pathname.endsWith('/posts')) return Response.json(fixture.slice(0, 1));
    return Response.json([]);
  } });
  let timer;
  try {
    const result = await Promise.race([h.api.getCategoryPageData('education', 1, 40), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Optional magazine page blocked category listing')), 1000); })]);
    assert.equal(result.posts[0].id, fixture[0].id);
  } finally { clearTimeout(timer); release(); }
  await h.api.getMagazinePosts();
});

test('embedded native PDF reader defers loading and reader links disable prefetch', () => {
  const { default: Reader } = compile(readFileSync(new URL('../components/MagazineArticleReader.tsx', import.meta.url), 'utf8'), name => {
    if (name === 'react/jsx-runtime') return require(name);
    if (name === '@/lib/wordpress') return { getMagazinePdfReaderUrl: () => '/api/magazine-pdf?url=public' };
    return { default: {} };
  });
  const tree = Reader({ issue: { title: 'Magazine', pdfUrl: 'public' } });
  assert.equal(tree.props.children[0].type, 'iframe');
  assert.equal(tree.props.children[0].props.loading, 'lazy');
  assert.match(tree.props.children[0].props.src, /#toolbar=1&navpanes=0$/);
  for (const file of ['components/LatestMagazine.tsx', 'components/MobileMagazineFeed.tsx', 'app/page.tsx']) {
    assert.match(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), /prefetch=\{false\}/, file);
  }
});
