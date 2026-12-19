import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../js/admin-books.js', import.meta.url), 'utf8');

test('coupon cards expose edit and activation controls without duplicate IDs', () => {
  assert.match(js, /data-coupon-edit=/);
  assert.match(js, /data-coupon-toggle=/);
  for (const id of ['bookCouponAdminForm','bookCouponAdminSave','bookCouponAdminCancel','bookCouponEditNotice']) {
    assert.equal((html.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1);
  }
});

test('coupon edit loads exact usage count and existing book scope', () => {
  assert.match(js, /select\("id",\{count:"exact",head:true\}\)\.eq\("coupon_id",coupon\.id\)/);
  assert.match(js, /from\("book_coupon_books"\)\.select\("book_id"\)\.eq\("coupon_id",coupon\.id\)/);
  assert.match(js, /state\.couponUseCount=countResult\.count\|\|0/);
});

test('used coupons lock terms that would invalidate previous redemptions', () => {
  assert.match(js, /bookCouponAdminCode"\)\.disabled=used/);
  assert.match(js, /bookCouponAdminType"\)\.disabled=used/);
  assert.match(js, /bookCouponAdminValue"\)\.disabled=used/);
  assert.match(js, /bookCouponAdminAllBooks"\)\.disabled=used/);
  assert.match(js, /admin_update_book_coupon/);
  assert.match(js, /الحفاظ على سجل الاستخدام/);
});

test('edit and cancel reuse the existing coupon form instead of creating a duplicate', () => {
  assert.match(js, /if\(state\.editingCouponId\)/);
  assert.match(js, /resetCouponForm\(\)/);
  assert.match(js, /data-coupon-edit/);
  assert.match(js, /bookCouponAdminCancel.*addEventListener\("click",resetCouponForm\)/);
  assert.equal((html.match(/id="bookCouponAdminForm"/g) || []).length, 1);
});
