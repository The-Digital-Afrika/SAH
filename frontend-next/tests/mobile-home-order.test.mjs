import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../app/brand.css', import.meta.url), 'utf8');
const home = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
const mobile = css.split('/* Mobile homepage reading order;')[1].split('/* Equal mobile gutters')[0];

test('homepage mobile flow keeps the top and categories, then magazines between the existing ads', () => {
  assert.match(mobile, /@media \(max-width: 760px\)/);
  const ordered = [...mobile.matchAll(/body \.home-page\.modern-home (.+?) \{ order: (\d+);/g)]
    .sort((a, b) => Number(a[2]) - Number(b[2])).map(match => match[1]);
  assert.deepEqual(ordered, [
    '.home-lead-story', '[data-home-sidebar-magazine]',
    '.section-sidebar > [data-resource-ad][data-ad-format="small"]',
    '[data-home-category="partners"]', '[data-home-community-signup]', '.mobile-after-community',
    '[data-home-category="education"]', '.mobile-after-education', '.section-most-recent',
    '.section-sidebar > [data-resource-ad][data-ad-format="big"]',
    '[data-home-category="development"]', '.mobile-after-development',
    '[data-home-category="parenting"]', '.mobile-after-parenting',
    '[data-home-category="cooking-bonding"]', '.mobile-before-magazines',
    '[aria-labelledby="home-magazines-title"]', '.mobile-after-cooking', '[data-home-category="more-stories"]',
  ]);
  assert.match(home, /idSuffix="before-magazines"\s+wrapClassName="[^"]*mobile-before-magazines"/);
  assert.match(mobile, /:nth-child\(n\+3\)\s*\{\s*display: none !important/);
});
