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

test('active destinations are marked semantically by the shared link renderer', () => {
  assert.match(js, /function activeFor\(href, role\)/);
  assert.match(js, /if \(activeFor\(href, role\)\)/);
  assert.match(js, /link\.classList\.add\("is-active"\)/);
  assert.match(js, /link\.setAttribute\("aria-current", "page"\)/);
});

test('phones and tablets use the accessible top-bar drawer navigation', () => {
  assert.match(js, /\.dp-app-header__menu-toggle/);
  assert.match(js, /document\.body\.classList\.toggle\("dp-nav-open", open\)/);
  assert.match(js, /menuToggle\.setAttribute\("aria-expanded", String\(open\)\)/);
  assert.match(js, /event\.key === "Escape"/);
  assert.match(css, /@media\(max-width:1023px\)/);
  assert.match(css, /\.dp-app-header__nav\{top:var\(--dp-header-bar-height,58px\)/);
  assert.match(css, /body\.dp-nav-open \.dp-app-header__nav/);
});

test('desktop uses the fixed navigation rail and reserves page space', () => {
  assert.match(css, /@media\(min-width:1024px\)/);
  assert.match(css, /body\.dp-has-app-header\{padding-right:248px!important\}/);
  assert.match(css, /\.dp-app-header__nav\{top:62px;width:248px\}/);
});

test('obsolete navigation implementations are absent while the current backdrop remains', () => {
  for (const legacy of ['setCollapsed', 'isMobileHeader', 'is-drawer-open', 'dp-header-drawer-open', 'dp-header-sidebar-collapsed', 'dp-app-header__drawer-close', 'dp-app-header__collapse-toggle']) {
    assert.equal(js.includes(legacy) || css.includes(legacy), false, legacy + ' should not remain');
  }
  assert.match(js, /\.dp-app-header__backdrop/);
  assert.match(css, /\.dp-app-header__backdrop/);
});

test('navigation preserves reduced-motion accessibility and notification badge support', () => {
  assert.match(js, /dpNotificationBadge/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
});
