const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const originalFetch = global.fetch;
const blocked = [];
global.fetch = async (input, options) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (/(^|\.)sahomeschooling\.com$/i.test(url.hostname)) {
    blocked.push(url.toString());
    throw new Error('Retired hosting is offline');
  }
  return originalFetch(input, options);
};
const next = require('next');
const app = next({ dev: false, hostname: '127.0.0.1', port: 0 });
let server;
(async () => {
  await app.prepare();
  server = createServer(app.getRequestHandler());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/', '/education', '/magazines', '/ads.txt']) {
    const r = await originalFetch(origin + path, { signal: AbortSignal.timeout(90000) });
    assert.equal(r.status, 200, path);
    const text = await r.text();
    assert.doesNotMatch(text, /(?:https?:)?(?:\/|\\\/){2}(?:www\.)?sahomeschooling\.com\b/i, path);
    console.log('PASS', path, r.status, 'no retired hosting URLs');
  }
  for (const host of ['sahomeschooling.com', 'www.sahomeschooling.com']) {
    const r = await originalFetch(origin + '/api/magazine-pdf?url=' + encodeURIComponent(`https://${host}/wp-content/uploads/2026/11/issue.pdf`));
    assert.equal(r.status, 400);
  }
  assert.deepEqual(blocked, [], 'The app attempted to fetch retired hosting');
  console.log('PASS retired PDF hosts refused; zero retired-host fetch attempts');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await app.close();
});
