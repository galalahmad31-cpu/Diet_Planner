import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../js/admin-books.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../css/admin-books.css', import.meta.url), 'utf8');

test('coupon audience includes searchable target and exclusion pickers', () => {
  for (const id of ['couponIncludedSearch','couponIncludedResults','couponExcludedSearch','couponExcludedResults']) {
    assert.ok(html.includes('id="' + id + '"'));
  }
  assert.match(html, /ابحث بالاسم أو البريد الإلكتروني/);
});

test('audience selections are kept independently of the current search results', () => {
  assert.match(js, /couponAudience:\{included:new Set\(\),excluded:new Set\(\)\}/);
  assert.match(js, /includedIds=\[\.\.\.state\.couponAudience\.included\]/);
  assert.match(js, /excludedIds=\[\.\.\.state\.couponAudience\.excluded\]/);
  assert.match(js, /state\.couponAudience\.included=new Set\(rule\?\.included_user_ids/);
  assert.match(js, /state\.couponAudience\.excluded=new Set\(rule\?\.excluded_user_ids/);
});

test('audience search filters by professional name or email and preserves selected users', () => {
  assert.match(js, /\[user\.full_name,user\.email\]/);
  assert.match(js, /selected\.has\(user\.id\)/);
  assert.match(js, /slice\(0,60\)/);
  assert.doesNotMatch(js, /id="couponIncludedUsers"|id="couponExcludedUsers"/);
});

test('audience picker has compact responsive styling', () => {
  assert.match(css, /coupon-audience-picker/);
  assert.match(css, /coupon-audience-search/);
  assert.match(css, /@media\(max-width:700px\)/);
});
