import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../js/admin-books.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../css/admin-books.css', import.meta.url), 'utf8');

test('books administration keeps only its three book-management subtabs', () => {
  const keys = ['payment', 'manage', 'orders'];
  assert.equal((html.match(/data-books-view=/g) || []).length, 3);
  for (const key of keys) {
    assert.equal((html.match(new RegExp('id="booksAdminTab' + key + '"', 'g')) || []).length, 1);
    assert.equal((html.match(new RegExp('id="booksAdminView' + key + '"', 'g')) || []).length, 1);
    assert.match(html, new RegExp('aria-controls="booksAdminView' + key + '"'));
    assert.match(html, new RegExp('aria-labelledby="booksAdminTab' + key + '"'));
  }
  assert.doesNotMatch(html, /booksAdminTabcoupons|booksAdminTabuses/);
});

test('coupons use one shared form, list and usage history at the top level', () => {
  assert.equal((html.match(/data-tab="coupons"/g) || []).length, 1);
  assert.equal((html.match(/id="tab-coupons"/g) || []).length, 1);
  for (const id of ['couponAdminForm','couponAdminKind','couponsAdminList','couponsAdminUsesList']) {
    assert.equal((html.match(new RegExp('id="' + id + '"','g')) || []).length, 1);
  }
  assert.match(html, /id="tab-coupons"[^>]*style="display:none"/);
  assert.match(html, /إدارة الكوبونات/);
  assert.doesNotMatch(html, /subscriptionCouponAdminForm|bookCouponAdminForm|subscriptionCouponsList|bookCouponsList/);
  assert.doesNotMatch(html, /id="booksAdminViewcoupons"|id="booksAdminViewuses"/);
});

test('existing book features remain in one dedicated panel each', () => {
  const ids = ['booksPaymentMethod', 'booksAdminList', 'booksOrdersList'];
  for (const id of ids) assert.equal((html.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1);
  assert.match(html, /id="booksAdminViewpayment"[^>]*role="tabpanel"/);
  for (const key of ['manage', 'orders']) {
    assert.match(html, new RegExp('id="booksAdminView' + key + '"[^>]*hidden'));
  }
});

test('the admin router loads coupons through the existing books coupon controller', () => {
  const adminJs = readFileSync(new URL('../../js/admin.js', import.meta.url), 'utf8');
  assert.match(adminJs, /'books','coupons','privacy'/);
  const router = adminJs.match(/function switchTab\(tab\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';\n  assert.match(router, /if\(tab==='coupons'\)\s*\{[\s\S]*?window\.DPAdminBooks\?\.load\?\.\(\);[\s\S]*?\}/);
  assert.match(js, /window\.DPAdminBooks=Object\.freeze\(\{load:\(\)=>loadAll\(\)\}\)/);
  assert.match(js, /querySelector\(\x27\[data-tab="coupons"\]\x27\)/);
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

test('unified coupon form and delegated list handlers are registered once', () => {
  assert.equal((js.match(/couponAdminForm"\)\.addEventListener\("submit",saveCoupon\)/g) || []).length, 1);
  assert.equal((js.match(/couponAdminCancel"\)\.addEventListener\("click",resetCouponForm\)/g) || []).length, 1);
  assert.equal((js.match(/couponsAdminList"\)\.addEventListener\("click"/g) || []).length, 1);
  for (const name of ['renderCoupons','renderCouponUses','resetCouponForm','openCouponForm','saveCoupon','toggleCoupon']) {
    assert.equal((js.match(new RegExp('function ' + name + '\\s*\\(', 'g')) || []).length, 1);
  }
  assert.doesNotMatch(js, /subscriptionCouponAdminForm|bookCouponAdminForm|renderSubscriptionCoupons|saveSubscriptionCoupon|function createCoupon/);
});

test('coupon workspace styles are not duplicated', () => {
  const rule = /#tab-coupons \.books-admin-panel\{margin:0\}/g;
  assert.equal((css.match(rule) || []).length, 1);
});
