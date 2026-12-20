import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../../supabase/migrations/20261220021954_add_subscription_coupon_plan_targets.sql', import.meta.url), 'utf8');
const scopeMigration = readFileSync(new URL('../../supabase/migrations/20261220022357_lock_used_subscription_coupon_plan_scope.sql', import.meta.url), 'utf8');
const inactivePlanMigration = readFileSync(new URL('../../supabase/migrations/20261220022409_allow_existing_inactive_coupon_plans_on_edit.sql', import.meta.url), 'utf8');
const adminHtml = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const adminJs = readFileSync(new URL('../../js/admin-books.js', import.meta.url), 'utf8');

test('the unified coupon form offers one all-plans switch and a targeted plan selector', () => {
  assert.equal((adminHtml.match(/id="couponAdminAllPlans"/g) || []).length, 1);
  assert.equal((adminHtml.match(/id="couponAdminPlans"/g) || []).length, 1);
  assert.match(adminJs, /couponAdminPlans.*selectedOptions/);
  assert.match(adminJs, /plan_ids:kind==="subscription"&&!allPlans\?selectedPlans:\[\]/);
});

test('coupon form shows only the selected coupon kind and loads active paid plans only', () => {
  assert.match(adminJs, /couponAdminBooksField"\)\.hidden=!book/);
  assert.match(adminJs, /couponAdminPlansField"\)\.hidden=book/);
  assert.match(adminJs, /from\("subscription_plans"\)[\s\S]*?\.eq\("is_active",true\)[\s\S]*?\.eq\("is_free_trial",false\)[\s\S]*?\.gt\("price",0\)/);
  assert.match(adminJs, /state\.plans\.map\(plan=>/);
  assert.match((readFileSync(new URL('../../css/admin-books.css', import.meta.url), 'utf8')), /#tab-coupons \.book-coupon-admin-form \\[hidden\\]\{display:none!important\}/);
});

test('admin save validates paid active plans and persists a single all-or-selected scope', () => {
  assert.match(migration, /add column if not exists applies_to_all boolean not null default true/i);
  assert.match(migration, /create table if not exists public\.subscription_coupon_plans/i);
  assert.match(migration, /p\.is_active=true and p\.is_free_trial=false and p\.price>0/i);
  assert.match(migration, /insert into public\.subscription_coupon_plans/i);
  assert.match(migration, /delete from public\.subscription_coupon_plans where coupon_id=p_coupon_id/i);
});

test('coupon plan scope is enforced by both preview and final subscription creation', () => {
  assert.equal((migration.match(/coupon_not_valid_for_selected_plan/g) || []).length, 2);
  assert.match(migration, /function public\.preview_subscription_coupon\(p_plan_id uuid, p_code text\)/i);
  assert.match(migration, /function public\.create_subscription\([\s\S]*?p_coupon_code text default null/i);
});

test('legacy subscription coupons retain all-plan scope and used coupon terms stay protected', () => {
  assert.match(migration, /applies_to_all boolean not null default true/i);
  assert.match(migration, /v_all is distinct from v_coupon\.applies_to_all/i);
  assert.match(migration, /v_count>0 and \([\s\S]*?v_code is distinct from v_coupon\.code[\s\S]*?v_type is distinct from v_coupon\.discount_type[\s\S]*?v_value is distinct from v_coupon\.discount_value/i);
});

test('the target relation is protected by RLS and admin-only read access', () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /create policy subscription_coupon_plans_admin_read[\s\S]*?using \(\(select public\.is_admin\(\)\)\)/i);
  assert.match(migration, /revoke all on public\.subscription_coupon_plans from anon,\s*authenticated/i);
});

test('used coupons cannot silently change their selected plan set', () => {
  assert.match(scopeMigration, /v_all is distinct from v_coupon\.applies_to_all/i);
  assert.match(scopeMigration, /not cp\.plan_id=any\(v_plan_ids\)/i);
  assert.match(scopeMigration, /not exists \([\s\S]*?cp\.plan_id=requested\.plan_id/i);
  assert.match(scopeMigration, /لا يمكن تغيير الكود أو نوع\/قيمة الخصم أو نطاق الباقات/);
});

test('editing a used coupon remains possible if its existing target plan is now inactive', () => {
  assert.match(inactivePlanMigration, /p\.is_active=true or exists \(select 1 from public\.subscription_coupon_plans cp where cp\.coupon_id=p_coupon_id and cp\.plan_id=p\.id\)/i);
});
