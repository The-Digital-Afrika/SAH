import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const fields = { firstName: 'Reader', lastName: 'Example', email: 'reader@example.com' };
const credentials = { MAILBLAZE_API_KEY: 'test-key-not-real', MAILBLAZE_LIST_UID: 'test_list_123' };
const noNetwork = async () => { throw new Error('Unexpected network request'); };
function modules(globals = {}) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    const { outputText } = ts.transpileModule(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
    cache.set(file, exports);
    vm.runInNewContext(outputText, {
      exports, Request, Response, URL, URLSearchParams, AbortController, TextDecoder, RangeError, setTimeout, clearTimeout,
      process: { env: {} }, fetch: noNetwork, console: { info() {} },
      require(name) {
        if (name === 'server-only') return {};
        if (name === './newsletter-rate-limit') return load('lib/newsletter-rate-limit.ts');
        if (name === '@/lib/newsletter-submission') return load('lib/newsletter-submission.ts');
        return require(name);
      }, ...globals,
    });
    return exports;
  }
  return load;
}
const load = modules();
const { submitNewsletter } = load('lib/newsletter-submission.ts');
const { createNewsletterLimiter } = load('lib/newsletter-rate-limit.ts');
const request = (data = fields, extra = {}) => new Request('https://homeandschool.co.za/api/newsletter', { method: 'POST', headers: { origin: 'https://homeandschool.co.za', 'content-type': 'application/json', ...extra }, body: JSON.stringify(data) });
function options(extra = {}) { return { env: credentials, limiter: createNewsletterLimiter(), log() {}, fetchImpl: noNetwork, ...extra }; }
const created = () => Response.json({ status: 'success', code: '000.001', data: { subscriber_uid: 'synthetic_uid' } }, { status: 201 });

test('direct creation sends exactly one form-encoded request, raw authorization and four whitelisted fields', async () => {
  let calls = 0;
  const r = await submitNewsletter(request({ ...fields, listUid: 'attacker_list', status: 'confirmed' }), options({ fetchImpl: async (url, init) => {
    calls++;
    assert.equal(url, 'https://control.mailblaze.com/api/lists/test_list_123/subscribers');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, credentials.MAILBLAZE_API_KEY);
    assert.equal(init.headers['Content-Type'], 'application/x-www-form-urlencoded');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.deepEqual(Object.fromEntries(init.body), { EMAIL: fields.email, FNAME: fields.firstName, LNAME: fields.lastName, NAME: fields.firstName });
    assert.ok(init.signal);
    return created();
  } }));
  assert.equal(calls, 1);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).submitted, true);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
});

test('creation, duplicate, unsubscribed conflict and blacklist receive identical neutral acknowledgements with no follow-up', async () => {
  let expected;
  for (const result of [created(), Response.json({ status: 'error', code: '140.006', data: { status: 'unsubscribed' } }, { status: 409 }), Response.json({ status: 'error', code: '140.009', message: fields.email + ' blacklisted' }, { status: 422 }), Response.json({ code: '140.015' }, { status: 409 }), new Response('Conflict', { status: 409 })]) {
    let calls = 0;
    const r = await submitNewsletter(request(), options({ fetchImpl: async (_, init) => { calls++; assert.equal(init.method, 'POST'); return result; } }));
    assert.equal(r.status, 200);
    const data = await r.json();
    if (!expected) expected = data;
    assert.deepEqual(data, expected);
    assert.doesNotMatch(JSON.stringify(data), /subscriber_uid|unsubscribed|blacklist|exists|confirm|inbox/i);
    assert.equal(calls, 1);
  }
});

test('HTTP 201 and a documented success envelope are both required for creation', async () => {
  for (const response of [Response.json({ status: 'success', code: '000.001' }), Response.json({ status: 'error', code: '140.011' }, { status: 201 }), Response.json({ status: 'success' }, { status: 201 }), new Response('<html>OK</html>', { status: 201 }), Response.json(null, { status: 201 }), new Response(null, { status: 302 })]) {
    const r = await submitNewsletter(request(), options({ fetchImpl: async () => response }));
    assert.equal(r.status, 502);
    assert.equal((await r.json()).submitted, undefined);
  }
  const r = await submitNewsletter(request(), options({ fetchImpl: async () => Response.json({ status: 'success', code: '000.000' }, { status: 201 }) }));
  assert.equal(r.status, 200);
});

test('invalid input, honeypot, oversized and malformed bodies never contact provider', async () => {
  for (const data of [null, [], { ...fields, email: 'bad' }, { ...fields, company: 'spam' }, { ...fields, firstName: 'x'.repeat(101) }, { ...fields, firstName: '<script>' }, { ...fields, lastName: '\nHeader' }]) {
    assert.equal((await submitNewsletter(request(data), options())).status, 400);
  }
  assert.equal((await submitNewsletter(request({ ...fields, firstName: 'x'.repeat(5000) }), options())).status, 413);
  assert.equal((await submitNewsletter(request(fields, { 'content-type': 'text/plain' }), options())).status, 415);
  const invalidJson = new Request('https://homeandschool.co.za/api/newsletter', { method: 'POST', headers: { origin: 'https://homeandschool.co.za', 'content-type': 'application/json' }, body: '{' });
  assert.equal((await submitNewsletter(invalidJson, options())).status, 400);
  let canceled = false;
  const streamed = new Request('https://homeandschool.co.za/api/newsletter', { method: 'POST', headers: { origin: 'https://homeandschool.co.za', 'content-type': 'application/json' }, duplex: 'half', body: new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(4097)); }, cancel() { canceled = true; } }) });
  assert.equal((await submitNewsletter(streamed, options())).status, 413);
  assert.equal(canceled, true);
});

test('origin checks reject cross-site and missing-origin requests while allowing configured reverse-proxy origin', async () => {
  for (const extra of [{ origin: 'https://other.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await submitNewsletter(request(fields, extra), options())).status, 403);
  }
  const missing = request(); missing.headers.delete('origin');
  assert.equal((await submitNewsletter(missing, options())).status, 403);
  const internal = new Request('http://127.0.0.1:3000/api/newsletter', { method: 'POST', headers: { origin: 'https://homeandschool.co.za', 'content-type': 'application/json' }, body: JSON.stringify(fields) });
  assert.equal((await submitNewsletter(internal, options({ siteOrigin: 'https://homeandschool.co.za/', fetchImpl: async () => created() }))).status, 200);
});

test('staging is blocked in the helper and public route even with valid credentials', async () => {
  assert.equal((await submitNewsletter(request(), options({ env: { ...credentials, NEXT_PUBLIC_STAGING: 'true' } }))).status, 403);
  let calls = 0;
  const route = modules({ process: { env: { NEXT_PUBLIC_STAGING: 'true' } }, fetch: async () => { calls++; throw new Error(); } })('app/api/newsletter/route.ts');
  assert.equal((await route.POST(request())).status, 403);
  assert.equal(calls, 0);
});

test('missing credentials and unsafe configuration fail closed without key leakage or network calls', async () => {
  for (const env of [{}, { MAILBLAZE_API_KEY: credentials.MAILBLAZE_API_KEY }, { ...credentials, MAILBLAZE_LIST_UID: '../other' }, { ...credentials, MAILBLAZE_API_KEY: 'Bearer test-key' }, { ...credentials, MAILBLAZE_API_KEY: 'bad\nkey' }]) {
    const logs = [];
    const r = await submitNewsletter(request(), options({ env, log: data => logs.push(data) }));
    assert.equal(r.status, 503);
    assert.deepEqual(JSON.parse(JSON.stringify(logs)), [{ event: 'configuration' }]);
    assert.doesNotMatch(await r.text(), /API_KEY|LIST_UID|test-key|reader@/);
  }
});

test('provider errors stay generic; diagnostics contain only safe event, status and validated code', async () => {
  for (const [status, code, expected] of [[401, '100.006', 503], [403, '100.006', 503], [404, '140.001', 502], [422, '140.005', 400], [422, '140.010', 502], [500, '140.011', 503], [503, '140.011', 503]]) {
    const logs = [];
    const r = await submitNewsletter(request(), options({ log: data => logs.push(data), fetchImpl: async () => Response.json({ status: 'error', code, message: fields.email + credentials.MAILBLAZE_API_KEY, data: fields }, { status }) }));
    assert.equal(r.status, expected);
    const output = JSON.stringify(logs) + await r.text();
    for (const sensitive of [fields.email, fields.firstName, fields.lastName, credentials.MAILBLAZE_API_KEY]) assert.ok(!output.includes(sensitive));
    assert.equal(logs[0].upstreamStatus, status);
  }
});

test('provider rate limits preserve a bounded Retry-After without automatically retrying', async () => {
  let calls = 0;
  const r = await submitNewsletter(request(), options({ fetchImpl: async () => { calls++; return Response.json({ status: 'error' }, { status: 429, headers: { 'retry-after': '120' } }); } }));
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '120');
  assert.equal(calls, 1);
});

test('provider deadline returns promptly, aborts the request and sanitizes network failures', async () => {
  let signal;
  const logs = [];
  const r = await submitNewsletter(request(), options({ timeoutMs: 5, log: entry => logs.push(entry), fetchImpl: async (_, init) => { signal = init.signal; return new Promise(() => {}); } }));
  assert.equal(r.status, 504);
  assert.equal(signal.aborted, true);
  assert.equal(logs[0].event, 'timeout');
  const slowBody = await submitNewsletter(request(), options({ timeoutMs: 5, fetchImpl: async (_, init) => new Response(new ReadableStream({ start(c) { init.signal.addEventListener('abort', () => c.error(new Error('aborted'))); } }), { status: 201, headers: { 'content-type': 'application/json' } }) }));
  assert.equal(slowBody.status, 504);
  const failed = await submitNewsletter(request(), options({ fetchImpl: async () => { throw new Error(fields.email + credentials.MAILBLAZE_API_KEY); } }));
  assert.equal(failed.status, 503);
  assert.doesNotMatch(await failed.text(), /test-key|reader@/);
});

test('email, client and global rate limits apply synchronously and recover after expiry', () => {
  let now = 0;
  const limiter = createNewsletterLimiter(() => now);
  for (let i = 0; i < 3; i++) assert.equal(limiter.email('Reader@Example.com').allowed, true);
  assert.equal(limiter.email('reader@example.com').allowed, false);
  for (let i = 0; i < 5; i++) assert.equal(limiter.request('192.0.2.1').allowed, true);
  assert.equal(limiter.request('192.0.2.1').allowed, false);
  now = 3_600_001;
  assert.equal(limiter.email('reader@example.com').allowed, true);
  const global = createNewsletterLimiter();
  for (let i = 0; i < 60; i++) assert.equal(global.request('client-' + i).allowed, true);
  assert.equal(global.request('one-more-client').allowed, false);
});

test('proxy identity is ignored unless explicitly trusted and validated', async () => {
  const identities = [];
  const limiter = { request: client => { identities.push(client); return { allowed: true }; }, email: () => ({ allowed: true }) };
  for (const [env, ip] of [[credentials, '192.0.2.1'], [{ ...credentials, NEWSLETTER_TRUST_PROXY: 'true' }, '192.0.2.1'], [{ ...credentials, NEWSLETTER_TRUST_PROXY: 'true' }, 'forged, chain']]) {
    await submitNewsletter(request(fields, { 'x-real-ip': ip, 'x-forwarded-for': '192.0.2.99' }), options({ env, limiter, fetchImpl: async () => created() }));
  }
  assert.deepEqual(identities, [null, '192.0.2.1', null]);
});

test('local limiter blocks repeated provider calls and includes Retry-After', async () => {
  let calls = 0;
  const shared = options({ fetchImpl: async () => { calls++; return created(); } });
  for (let i = 0; i < 3; i++) assert.equal((await submitNewsletter(request(), shared)).status, 200);
  const blocked = await submitNewsletter(request(), shared);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal(calls, 3);
});

test('newsletter source has no WordPress scraping dependencies and keeps credentials server-only', () => {
  const server = readFileSync(new URL('../lib/newsletter-submission.ts', import.meta.url), 'utf8');
  assert.match(server, /import "server-only"/);
  assert.doesNotMatch(server, /cms\.homeandschool|3792|_mb4wp|<form|Bearer /);
  const client = readFileSync(new URL('../lib/newsletter-client.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(client, /MAILBLAZE_API_KEY|MAILBLAZE_LIST_UID|newsletter-submission/);
});
