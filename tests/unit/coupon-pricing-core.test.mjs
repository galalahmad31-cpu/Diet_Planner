import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../../supabase/migrations/20261222090000_centralize_coupon_discount_calculation.sql', import.meta.url), 'utf8');
const lower = migration.toLowerCase();

test('all three coupon pricing flows use the single private calculator', () => {
  assert.ok(lower.includes('create or replace function private.calculate_coupon_amounts'));
  assert.equal((lower.match(/from private\.calculate_coupon_amounts\(/g) || []).length, 3);
  assert.ok(lower.includes('security invoker'));
  assert.ok(lower.includes('revoke all on function private.calculate_coupon_amounts(numeric,text,numeric) from public, anon, authenticated'));
});

test('all four PL/pgSQL function bodies use valid dollar delimiters', () => {
  assert.equal((migration.match(/as \$function\$/gi) || []).length, 4);
  assert.equal((migration.match(/^\$function\$;$/gm) || []).length, 4);
  assert.ok(!/as \$function\$;/i.test(migration));
});

test('shared pricing validates inputs and retains all supported discount modes', () => {
  assert.ok(lower.includes("p_discount_type not in ('percent','fixed','final_price')"));
  assert.ok(lower.includes("p_discount_type = 'percent' and p_discount_value > 100"));
  assert.ok(lower.includes("p_discount_value::text in ('nan','infinity','-infinity')"));
  assert.ok(lower.includes("p_original_amount::text in ('nan','infinity','-infinity')"));
  for (const mode of ['percent', 'fixed', 'final_price']) assert.ok(lower.includes("when '" + mode + "'"));
  assert.ok(lower.includes('greatest(0.01,v_original-v_discount)'));
});

test('product-specific eligibility, redemption and concurrency controls remain intact', () => {
  assert.ok(lower.includes('public.book_coupon_uses'));
  assert.ok(lower.includes('public.subscription_coupon_uses'));
  assert.ok(lower.includes('for update'));
  assert.ok(lower.includes('pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0))'));
  assert.ok(lower.includes('coupon_not_valid_for_selected_plan'));
  assert.ok(lower.includes('coupon_not_applicable_to_book'));
});

test('reward coupon issuance serializes identical source keys and validates replay identity', () => {
  const rewardMigration = readFileSync(new URL('../../supabase/migrations/20261222100000_harden_reward_coupon_idempotency.sql', import.meta.url), 'utf8').toLowerCase();
  assert.ok(rewardMigration.includes('pg_advisory_xact_lock(hashtextextended(p_source_key, 9876))'));
  assert.ok(rewardMigration.includes('where source_key=p_source_key'));
  assert.ok(rewardMigration.includes('p_source_type is null'));
  assert.ok(rewardMigration.includes('already assigned to a different reward'));
  assert.ok(rewardMigration.includes('invalid subscription target'));
  assert.ok(rewardMigration.includes('invalid book target'));
  assert.ok(rewardMigration.includes('revoke execute on function public.issue_reward_coupon'));
});
