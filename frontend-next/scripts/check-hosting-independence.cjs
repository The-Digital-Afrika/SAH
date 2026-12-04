let assert, createServer, app;
let wordpressHost;
const originalFetch = global.fetch;
const blocked = [];
global.fetch = async (input, options) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (/(^|\.)sahomeschooling\.com$|^(?:staging-)?cms\.homeandschool\.co\.za$/i.test(url.hostname)) {
    blocked.push(url.toString());
    throw new Error('Retired hosting is offline');
  }
  if (['homeandschool.co.za', 'staging.homeandschool.co.za'].includes(url.hostname) && url.hostname !== wordpressHost) {
    blocked.push(url.toString());
    throw new Error('Other environment is offline');
  }
  return originalFetch(input, options);
};

let server;
(async () => {
  assert = (await import('node:assert/strict')).default;
  ({ createServer } = await import('node:http'));
  const next = (await import('next')).default;
  const { getWordPressConfig } = await import('../lib/wordpress-config.mjs');
  wordpressHost = new URL(getWordPressConfig(process.env).wordpressApiUrl).hostname;
  app = next({ dev: false, hostname: '127.0.0.1', port: 0 });
  await app.prepare();
  server = createServer(app.getRequestHandler());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/', '/education', '/parenting?page=2', '/development', '/cooking-bonding', '/magazines', '/api/search?q=exams', '/ads.txt']) {
    const r = await originalFetch(origin + path, { signal: AbortSignal.timeout(90000) });
    assert.equal(r.status, 200, path);
    const text = await r.text();
    assert.doesNotMatch(text, /(?:https?:)?(?:\/|\\\/){2}(?:(?:www\.)?sahomeschooling\.com|(?:staging-)?cms\.homeandschool\.co\.za)\b/i, path);
    const otherHost = wordpressHost === 'homeandschool.co.za' ? 'staging.homeandschool.co.za' : 'homeandschool.co.za';
    assert.ok(!text.replaceAll('\\/', '/').includes(`https://${otherHost}/wordpress/`), 'Rendered media must not depend on the other environment');
    console.log('PASS', path, r.status, 'no retired hosting URLs');
  }
  for (const host of ['sahomeschooling.com', 'www.sahomeschooling.com', 'cms.homeandschool.co.za', 'staging-cms.homeandschool.co.za']) {
    const r = await originalFetch(origin + '/api/magazine-pdf?url=' + encodeURIComponent(`https://${host}/wp-content/uploads/2026/11/issue.pdf`));
    assert.equal(r.status, 400);
  }
  assert.deepEqual(blocked, [], 'The app attempted to fetch retired hosting');
  console.log('PASS retired PDF hosts refused; zero retired-host fetch attempts');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (app) await app.close();
});
