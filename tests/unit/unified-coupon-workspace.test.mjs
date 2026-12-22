import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../../supabase/migrations/20261219204653_unify_coupon_admin_and_secure_saves.sql', import.meta.url), 'utf8');

test('book coupon creation is atomic and restricted to administrators', () => {
  assert.match(migration, /function public\.admin_create_book_coupon\(\s*p_coupon jsonb,\s*p_book_ids uuid\[\]/i);
  assert.match(migration, /auth\.uid\(\) is null or not public\.is_admin\(\)/i);
  assert.match(migration, /insert into public\.book_coupon_books/i);
  assert.match(migration, /revoke all on function public\.admin_create_book_coupon\(jsonb,uuid\[\]\) from public,anon/i);
});

test('subscription coupon edits lock the record and protect historical terms', () => {
  assert.match(migration, /function public\.admin_save_subscription_coupon\(\s*p_coupon_id uuid,\s*p_coupon jsonb/i);
  assert.match(migration, /where id=p_coupon_id for update/i);
  assert.match(migration, /v_count>0 and \([\s\S]*?v_code is distinct from v_coupon\.code[\s\S]*?v_type is distinct from v_coupon\.discount_type[\s\S]*?v_value is distinct from v_coupon\.discount_value/i);
  assert.match(migration, /v_limit<v_count/i);
  assert.match(migration, /revoke all on function public\.admin_save_subscription_coupon\(uuid,jsonb\) from public,anon/i);
});
