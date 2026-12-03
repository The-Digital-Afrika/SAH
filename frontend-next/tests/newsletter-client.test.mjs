import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function compile(file, globals, imports = () => { throw new Error('Unexpected import'); }) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  vm.runInNewContext(outputText, { exports, require: imports, AbortController, ...globals });
  return exports;
}
const values = { firstName: 'Reader', email: 'reader@example.com' };
function browser(fetch) {
  const timers = [], cleared = [], stored = [];
  const api = compile('lib/newsletter-client.ts', { fetch, window: {
    setTimeout(fn, duration) { assert.equal(duration, 15000); timers.push(fn); return timers.length; },
    clearTimeout(id) { cleared.push(id); },
    localStorage: { setItem(...args) { stored.push(args); } },
  } });
  return { ...api, timers, cleared, stored };
}

test('browser timeout aborts signup, clears timer and does not mark a failed request complete', async () => {
  const b = browser(async (url, init) => {
    assert.equal(url, '/api/newsletter');
    assert.equal(init.method, 'POST');
    return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  });
  const pending = b.subscribeToNewsletter(values);
  b.timers[0]();
  await assert.rejects(pending, /Signup took too long/);
  assert.deepEqual(b.cleared, [1]);
  assert.deepEqual(b.stored, []);
});

test('successful browser acknowledgement retains the popup suppression key without extra fields or credentials', async () => {
  const b = browser(async (_, init) => {
    assert.deepEqual(JSON.parse(init.body), values);
    assert.equal(init.headers.Authorization, undefined);
    return Response.json({ submitted: true, message: 'Your newsletter request has been received.' });
  });
  assert.equal(await b.subscribeToNewsletter(values), 'Your newsletter request has been received.');
  assert.deepEqual(b.stored, [['home-school:mailblaze-signup-complete', 'true']]);
  assert.deepEqual(b.cleared, [1]);
});

test('malformed, failed and network responses provide friendly errors and always clear the browser timer', async () => {
  for (const fetch of [async () => new Response('<html>offline</html>'), async () => Response.json(null), async () => Response.json({ error: 'Please wait a little before trying again.' }, { status: 429 }), async () => { throw new Error('Internal transport diagnostic'); }]) {
    const b = browser(fetch);
    await assert.rejects(b.subscribeToNewsletter(values), /try(?:ing)? again/i);
    assert.deepEqual(b.cleared, [1]);
    assert.deepEqual(b.stored, []);
  }
});

test('newsletter form resets pending on failure and remains usable for a later successful attempt', async () => {
  const states = [];
  let cursor = 0, rejectSignup, resets = 0;
  let signup = () => new Promise((_, reject) => { rejectSignup = reject; });
  const jsx = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
  const { default: Form } = compile('components/NewsletterForm.tsx', { FormData: class { get(name) { return ({ 'first-name': 'Reader', 'last-name': '', email: values.email, company: '' })[name]; } } }, name => {
    if (name === 'react/jsx-runtime') return jsx;
    if (name === 'react') return { useState(initial) { const i = cursor++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = value; }]; } };
    if (name === '@/lib/newsletter-client') return { subscribeToNewsletter: (...args) => signup(...args) };
    throw new Error(name);
  });
  const render = () => { cursor = 0; return Form({ idPrefix: 'test' }); };
  const event = { preventDefault() {}, currentTarget: { reset() { resets++; } } };
  const first = render().props.onSubmit(event);
  assert.equal(states[1], true);
  rejectSignup(new Error('Signup took too long. Please try again shortly.'));
  await first;
  assert.equal(states[1], false);
  assert.equal(states[0], false);
  assert.equal(resets, 0);
  signup = async () => 'Your newsletter request has been received.';
  await render().props.onSubmit(event);
  assert.equal(states[1], false);
  assert.equal(states[0], true);
  assert.equal(resets, 1);
});
