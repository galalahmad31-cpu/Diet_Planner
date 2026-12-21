import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../../js/app-header.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../css/app-header.css', import.meta.url), 'utf8');

test('shared header is the single role-aware navigation renderer', () => {
  assert.match(js, /const professionalPages = \[/);
  assert.match(js, /const patientPages = \[/);
  assert.match(js, /const publicPages = \[/);
  assert.match(js, /items\.forEach\(item => track\.append\(makeLink\(item, role\)\)\)/);
  assert.match(js, /header\.dataset\.accountRole = role/);
});

test('navigation automatically reveals the active destination', () => {
  assert.match(js, /function revealActiveNavigation\(track\)/);
  assert.match(js, /inline:\s*"center"/);
  assert.match(js, /requestAnimationFrame\(\(\) => revealActiveNavigation\(track\)\)/);
});

test('mobile keeps the shared horizontal navigation at the top below the brand row', () => {
  assert.match(css, /@media\\(max-width:767px\\)/);
  assert.match(css, /\\.dp-app-header__nav\\{position:relative;inset:auto/);
  assert.match(css, /\\.dp-app-header__track\\{gap:6px;width:100%/);
  assert.doesNotMatch(css, /position:fixed;inset-inline:0;inset-block-end:0/);
  assert.doesNotMatch(css, /dp-nav-mobile-space|safe-area-inset-bottom/);
});
test('tablet and desktop use a top horizontal scrollable navigation track', () => {
  assert.match(css, /\.dp-app-header\{--dp-nav-green:#087F6B/);
  assert.match(css, /\.dp-app-header__track\{[\s\S]*?overflow-x:auto;overflow-y:hidden/);
  assert.match(css, /@media\(min-width:768px\)/);
  assert.match(css, /scroll-snap-type:x proximity/);
});

test('legacy drawer and collapsible sidebar implementation is removed', () => {
  for (const legacy of ['setCollapsed', 'isMobileHeader', 'is-drawer-open', 'dp-header-drawer-open', 'dp-header-sidebar-collapsed', 'dp-app-header__drawer-close', 'dp-app-header__backdrop', 'dp-app-header__collapse-toggle']) {
    assert.equal(js.includes(legacy) || css.includes(legacy), false, legacy + ' should not remain');
  }
});

test('navigation preserves reduced-motion accessibility and notification badge support', () => {
  assert.match(js, /prefers-reduced-motion/);
  assert.match(js, /dpNotificationBadge/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
});
