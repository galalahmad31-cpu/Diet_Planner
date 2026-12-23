import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../../supabase/migrations/20261223064104_coupon_usage_limit_per_user.sql', import.meta.url), 'utf8');
const adminHtml = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const adminJs = readFileSync(new URL('../../js/admin-books.js', import.meta.url), 'utf8');

test('book coupon usage limits are scoped to the signed-in user in preview and submission', () => {
  assert.match(migration, /preview_book_coupon[\s\S]*?u\.user_id=v_user[\s\S]*?submit_book_coupon_order[\s\S]*?u\.user_id=v_user/i);
});

test('subscription coupon usage limits are scoped to the signed-in user in preview and final creation', () => {
  assert.match(migration, /preview_subscription_coupon[\s\S]*?u\.user_id=v_user[\s\S]*?create_subscription[\s\S]*?u\.user_id = v_user_id/i);
});

test("admin validates the cap against each user's own redemption count", () => {
  assert.match(migration, /v_max_user_uses[\s\S]*?group by user_id[\s\S]*?v_max_uses < v_max_user_uses/i);
  assert.match(migration, /v_max_user_uses[\s\S]*?group by u\.user_id[\s\S]*?v_limit<v_max_user_uses/i);
});

test('coupon management labels the limit per user and avoids aggregate client-side validation', () => {
  assert.match(adminHtml, /الحد الأقصى لكل مستخدم/);
  assert.match(adminHtml, /بلا حد لكل مستخدم/);
  assert.match(adminJs, /الحد لكل مستخدم:/);
  assert.doesNotMatch(adminJs, /max<state\.couponUseCount/);
});
