import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../js/admin-books.js', import.meta.url), 'utf8');

test('coupon cards expose edit and activation controls without duplicate IDs', () => {
  assert.match(js, /data-coupon-edit=/);
  assert.match(js, /data-coupon-toggle=/);
  assert.match(html, /js\/admin-books\.js\?v=20261223-coupon-edit-v2/);
  assert.equal((html.match(/js\/admin-books\.js/g) || []).length, 1);
  for (const id of ['couponAdminForm','couponAdminSave','couponAdminCancel','couponAdminNotice']) {
    assert.equal((html.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1);
  }
});

test('coupon edit loads exact usage count and existing book scope', () => {
  assert.match(js, /select\("id",\{count:"exact",head:true\}\)\.eq\("coupon_id",coupon\.id\)/);
  assert.match(js, /from\("book_coupon_books"\)\.select\("book_id"\)\.eq\("coupon_id",coupon\.id\)/);
  assert.match(js, /state\.couponUseCount=count\|\|0/);
});

test('used coupons allow future-term edits while preserving historical snapshots', () => {
  assert.doesNotMatch(js, /couponAdminCode"\)\.disabled=used/);
  assert.doesNotMatch(js, /couponAdminType"\)\.disabled=used/);
  assert.doesNotMatch(js, /couponAdminValue"\)\.disabled=used/);
  assert.match(js, /الطلبات السابقة تحتفظ بقيمها وكودها المسجلين/);
  assert.match(js, /admin_update_book_coupon/);
  assert.match(js, /admin_save_subscription_coupon/);
  assert.match(js, /couponAdminCode\"\)\.value=coupon\.code/);
  assert.match(js, /couponAdminType\"\)\.value=coupon\.discount_type/);
  assert.match(js, /couponAdminValue\"\)\.value=coupon\.discount_value/);
});

test('edit and cancel reuse the existing coupon form instead of creating a duplicate', () => {
  assert.match(js, /if\(state\.editingCouponId\)/);
  assert.match(js, /resetCouponForm\(\)/);
  assert.match(js, /data-coupon-edit/);
  assert.match(js, /couponAdminCancel.*addEventListener\("click",resetCouponForm\)/);
  assert.equal((html.match(/id="couponAdminForm"/g) || []).length, 1);
});
