import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../../supabase/migrations/20261219202303_add_subscription_plan_coupons.sql', import.meta.url), 'utf8');
const checkout = readFileSync(new URL('../../js/subscription-plans.js', import.meta.url), 'utf8');
const profile = readFileSync(new URL('../../profile.html', import.meta.url), 'utf8');
const adminHtml = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const adminJs = readFileSync(new URL('../../js/admin-books.js', import.meta.url), 'utf8');
const adminMain = readFileSync(new URL('../../js/admin.js', import.meta.url), 'utf8');

test('subscription coupons use isolated tables and do not reuse book coupon records', () => {
  assert.match(migration, /create table public\.subscription_coupons/i);
  assert.match(migration, /create table public\.subscription_coupon_uses/i);
  assert.doesNotMatch(migration, /alter table public\.book_coupons/i);
  assert.match(migration, /alter table public\.subscriptions[\s\S]*?add column coupon_code_snapshot text/i);
});

test('subscription coupon preview is server-side and restricted to eligible paid plans', () => {
  assert.match(migration, /create or replace function public\.preview_subscription_coupon\(p_plan_id uuid, p_code text\)/i);
  assert.match(migration, /v_plan\.is_free_trial or v_plan\.price <= 0/i);
  assert.match(migration, /coupon_usage_limit_reached/i);
  assert.match(migration, /for update/i);
});

test('create_subscription accepts a coupon code and computes the discount in the database', () => {
  assert.match(migration, /create function public\.create_subscription\([\s\S]*?p_coupon_code text default null/i);
  assert.match(migration, /v_discount := case v_coupon\.discount_type/i);
  assert.match(migration, /insert into public\.subscription_coupon_uses/i);
  assert.match(migration, /revoke all on function public\.create_subscription\(uuid,text,text,text,text\) from public, anon/i);
});

test('checkout previews the coupon and submits only a server-verified code', () => {
  assert.match(profile, /id="subscriptionCouponCode"/);
  assert.match(profile, /id="applySubscriptionCouponBtn"/);
  assert.match(checkout, /preview_subscription_coupon/);
  assert.match(checkout, /p_coupon_code: trial \? null : \(state\.couponPreview\?\.code \|\| null\)/);
  assert.match(checkout, /تحقق من الكوبون أولًا قبل إرسال الطلب/);
  assert.match(checkout, /couponRequest/);
});

test('admin uses one coupon form, one mixed list and one mixed usage history', () => {
  for (const id of ['couponAdminForm','couponAdminKind','couponsAdminList','couponsAdminUsesList']) {
    assert.equal((adminHtml.match(new RegExp('id="' + id + '"','g')) || []).length, 1);
  }
  assert.doesNotMatch(adminHtml, /subscriptionCouponAdminForm|bookCouponAdminForm|subscriptionCouponsList|bookCouponsList/);
  assert.match(adminJs, /renderCoupons\(\)/);
  assert.match(adminJs, /renderCouponUses\(\)/);
  assert.match(adminJs, /admin_save_subscription_coupon/);
  assert.match(adminJs, /admin_create_book_coupon/);
  assert.match(adminJs, /admin_update_book_coupon/);
  assert.doesNotMatch(adminJs, /function renderSubscriptionCoupons|function saveSubscriptionCoupon|function createCoupon/);
});

test('admin subscription requests display the actual discounted amount and coupon snapshot', () => {
  assert.match(adminMain, /original_amount,discount_amount,final_amount,coupon_id,coupon_code_snapshot/);
  assert.match(adminMain, /s\.final_amount!=null\?money\(s\.final_amount\)/);
  assert.match(adminMain, /الأصل:/);
  assert.match(adminMain, /النهائي:/);
});

test('coupon admin loading settles each query independently and reports failures instead of leaving permanent loaders', () => {
  assert.match(adminJs, /Promise\.allSettled\(/);
  assert.match(adminJs, /تعذر تحميل الكوبونات:/);
  assert.match(adminJs, /تعذر تحميل سجل الاستخدام:/);
  assert.match(adminJs, /state\.loaded=true/);
  assert.match(adminJs, /couponAdminRefresh.*addEventListener\("click"/);
  assert.equal((adminHtml.match(/id="couponAdminRefresh"/g) || []).length, 1);
});
