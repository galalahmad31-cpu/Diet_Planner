import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const admin = readFileSync(new URL('../../js/admin-books.js', import.meta.url), 'utf8');
const adminHtml = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const rewards = readFileSync(new URL('../../js/rewards.js', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../../supabase/migrations/20261222110638_coupon_professional_audience_targeting.sql', import.meta.url), 'utf8');

test('coupon admin supports all professionals, selected professionals, and exclusions', () => {
  assert.match(adminHtml, /id="couponAudienceMode"/);
  assert.match(adminHtml, /value="all_professionals"/);
  assert.match(adminHtml, /value="selected"/);
  assert.match(adminHtml, /id="couponIncludedSearch"/);
  assert.match(adminHtml, /id="couponExcludedSearch"/);
  assert.match(admin, /admin_save_coupon_audience/);
  assert.match(admin, /state.editingCouponId=savedCouponId;state.editingCouponKind=kind/);
  assert.match(admin, /p_excluded_user_ids:excludedIds/);
});

test('audience is saved for both book and subscription coupon flows', () => {
  assert.match(admin, /p_coupon_kind:kind/);
  assert.match(admin, /coupon_audience_rules/);
  assert.match(admin, /account_type","professional"/);
});

test('database enforces audience eligibility when coupon use is recorded', () => {
  assert.match(migration, /private\.is_coupon_audience_eligible/);
  assert.match(migration, /enforce_subscription_coupon_audience/);
  assert.match(migration, /enforce_book_coupon_audience/);
  assert.match(migration, /p_user_id/);
  assert.match(migration, /excluded_user_ids/);
  assert.match(migration, /if not found then return false/);
});

test('eligible targeted offers are loaded into the member rewards page', () => {
  assert.match(migration, /get_my_available_coupons/);
  assert.match(rewards, /get_my_available_coupons/);
  assert.match(rewards, /العروض المتاحة لك/);
  assert.match(rewards, /يسري على:/);
});
