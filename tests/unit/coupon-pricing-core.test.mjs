import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../../supabase/migrations/20261222090000_centralize_coupon_discount_calculation.sql', import.meta.url), 'utf8');

test('book and subscription coupon paths delegate amount calculation to one private helper', () => {
  assert.match(migration, /create or replace function private\\.calculate_coupon_amounts/i);
  assert.equal((migration.match(/from private\\.calculate_coupon_amounts\\(/gi) || []).length, 3);
  assert.match(migration, /security invoker/i);
  assert.match(migration, /revoke all on function private\\.calculate_coupon_amounts\\(numeric,text,numeric\\) from public, anon, authenticated/i);
});

test('all PL/pgSQL bodies have one opening delimiter and a terminated closing delimiter', () => {
  assert.equal((migration.match(/as \\$function\\$/gi) || []).length, 4);
  assert.equal((migration.match(/^\\$function\\$;$/gm) || []).length, 4);
  assert.doesNotMatch(migration, /as \\$function\\$;/i);
});

test('shared coupon pricing validates input and preserves all supported discount types', () => {
  assert.match(migration, /p_discount_type is null or p_discount_type not in \\('percent','fixed','final_price'\\)/i);
  assert.match(migration, /p_discount_type = 'percent' and p_discount_value > 100/i);
  for (const kind of ['percent', 'fixed', 'final_price']) assert.match(migration, new RegExp("when '" + kind + "'", 'i'));
  assert.match(migration, /greatest\\(0\\.01,v_original-v_discount\\)/i);
});

test('coupon eligibility and redemption remain product-specific and subscription creation remains atomic', () => {
  assert.match(migration, /public\\.book_coupon_uses/i);
  assert.match(migration, /public\\.subscription_coupon_uses/i);
  assert.match(migration, /for update/i);
  assert.match(migration, /pg_advisory_xact_lock\\(hashtextextended\\(v_user_id::text, 0\\)\\)/i);
  assert.match(migration, /coupon_not_valid_for_selected_plan/i);
  assert.match(migration, /coupon_not_applicable_to_book/i);
});
