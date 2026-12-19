import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../js/admin-books.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../css/admin-books.css', import.meta.url), 'utf8');

test('books administration has exactly five unique subtabs and panels', () => {
  const keys = ['payment', 'manage', 'orders', 'coupons', 'uses'];
  assert.equal((html.match(/data-books-view=/g) || []).length, 5);
  for (const key of keys) {
    assert.equal((html.match(new RegExp('id="booksAdminTab' + key + '"', 'g')) || []).length, 1);
    assert.equal((html.match(new RegExp('id="booksAdminView' + key + '"', 'g')) || []).length, 1);
    assert.match(html, new RegExp('aria-controls="booksAdminView' + key + '"'));
    assert.match(html, new RegExp('aria-labelledby="booksAdminTab' + key + '"'));
  }
});

test('existing book features remain in one dedicated panel each', () => {
  const ids = ['booksPaymentMethod', 'booksAdminList', 'booksOrdersList', 'bookCouponAdminForm', 'bookCouponUsesList'];
  for (const id of ids) assert.equal((html.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1);
  assert.match(html, /id="booksAdminViewpayment"[^>]*role="tabpanel"/);
  for (const key of ['manage', 'orders', 'coupons', 'uses']) {
    assert.match(html, new RegExp('id="booksAdminView' + key + '"[^>]*hidden'));
  }
});

test('books data loads only when the main library or an unloaded view is opened', () => {
  assert.match(js, /function switchBooksView\(view\)/);
  assert.match(js, /if\(!state\.loaded&&!state\.busy\)void loadAll\(\)/);
  assert.match(js, /data-books-view/);
  assert.doesNotMatch(js, /await loadAll\(true\);\s*\$\("booksNewBtn"\)/);
  assert.match(js, /querySelector\(\x27\[data-tab="books"\]\x27\)\?\.addEventListener\("click",\(\)=>switchBooksView\("payment"\)\)/);
});

test('subtabs render as a horizontal touch-scrollable strip', () => {
  assert.match(css, /display:flex;flex-wrap:nowrap/);
  assert.match(css, /overflow-x:auto/);
  assert.match(css, /scroll-snap-type:x mandatory/);
  assert.match(css, /-webkit-overflow-scrolling:touch/);
  assert.doesNotMatch(css, /grid-template-columns:repeat\(5/);
});

test('subtab styles are scoped to books administration', () => {
  assert.match(css, /#tab-books \.books-admin-subtabs/);
  assert.match(css, /#tab-books \.books-admin-subpanel\[hidden\]/);
});
