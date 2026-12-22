import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const migration = read('../../supabase/migrations/20261222123913_centralize_promotion_notifications.sql').toLowerCase();
const eventTypes = read('../../supabase/migrations/20261222124156_extend_notification_event_types_for_promotions.sql').toLowerCase();
const activation = read('../../supabase/migrations/20261222125243_notify_reward_programs_on_activation_only.sql').toLowerCase();
const summaryMigration = read('../../supabase/migrations/20261222125424_add_readonly_promotions_summary.sql').toLowerCase();
const rewards = read('../../js/rewards.js');
const notifications = read('../../js/notifications.js');
const profile = read('../../profile.html');
const dashboardPage = read('../../app.html');
const dashboard = read('../../js/app-dashboard.js');
const adminBooks = read('../../js/admin-books.js');

test('coupon and reward-program events share one idempotent notification dispatcher', () => {
  assert.ok(migration.includes('private.dispatch_promotion_notifications'));
  assert.ok(migration.includes('on conflict(recipient_id,source_key) do nothing'));
  assert.ok(migration.includes('notify_coupon_audience_change'));
  assert.ok(migration.includes('notify_enabled_reward_programs'));
  assert.ok(eventTypes.includes("'promotion_offer'::text"));
  assert.ok(eventTypes.includes("'referral_program_enabled'::text"));
  assert.ok(eventTypes.includes("'loyalty_program_enabled'::text"));
});

test('coupon notifications honor professional targeting and exclusions', () => {
  assert.ok(migration.includes("new.audience_mode='all_professionals'"));
  assert.ok(migration.includes("p.account_type='professional'"));
  assert.ok(migration.includes('new.excluded_user_ids'));
  assert.ok(migration.includes('new.included_user_ids'));
  assert.ok(migration.includes("new.audience_mode='all_professionals'"));
});

test('program notifications use the configured eligible professional audiences', () => {
  assert.ok(migration.includes('new.allowed_referrer_ids'));
  assert.ok(migration.includes('new.loyalty_allowed_user_ids'));
  assert.ok(migration.includes("where event_type='referral_program_enabled' and read_at is null"));
  assert.ok(migration.includes("where event_type='loyalty_program_enabled' and read_at is null"));
});

test('reward-program notifications fire only on inactive-to-active transitions', () => {
  assert.ok(activation.includes("tg_op = 'update'"));
  assert.ok(activation.includes('v_referrals_was_active'));
  assert.ok(activation.includes('v_loyalty_was_active'));
  assert.ok(activation.includes('and not v_referrals_was_active'));
  assert.ok(activation.includes('and not v_loyalty_was_active'));
  assert.ok(activation.includes('pg_catalog.gen_random_uuid()'));
  assert.ok(activation.includes("source_key like 'promotion:program:referrals:%'"));
  assert.ok(activation.includes("source_key like 'promotion:program:loyalty:%'"));
});

test('specialist profile keeps one rewards destination without a duplicate summary strip', () => {
  assert.ok(profile.includes('id="profileTabRewards"'));
  assert.ok(profile.includes('id="profilePanelRewards"'));
  assert.ok(profile.includes('id="myRewardsContent"'));
  assert.ok(rewards.includes('get_my_available_coupons'));
  assert.ok(rewards.includes('get_my_rewards_dashboard'));
  assert.ok(!profile.includes('profileRewardsOverview'));
  assert.ok(!rewards.includes('renderRewardsOverview'));
});

test('specialist home shows personalized promotion and reward status without creating a second inbox', () => {
  assert.ok(dashboardPage.includes('id="dashboardPromotionsStatus"'));
  assert.match(dashboard, /rpc\("get_my_promotions_summary"\)/);
  assert.ok(summaryMigration.includes('create or replace function public.get_my_promotions_summary()'));
  assert.ok(summaryMigration.includes('get_my_available_coupons'));
  assert.ok(summaryMigration.includes('get_my_referral_invitee_benefit'));
  assert.ok(summaryMigration.includes('grant execute on function public.get_my_promotions_summary() to authenticated'));
  assert.ok(dashboard.includes('get_my_promotions_summary'));
  assert.doesNotThrow(() => new vm.Script(dashboard));
});

test('promotion notifications open the existing rewards page and scripts parse', () => {
  assert.ok(notifications.includes('profile.html#rewards'));
  assert.ok(notifications.includes("'promotion_offer'"));
  assert.doesNotThrow(() => new vm.Script(rewards));
  assert.doesNotThrow(() => new vm.Script(notifications));
});


test('coupon edits create a new ordinary offer notification revision only once', () => {
  const revision = (read('../../supabase/migrations/20261222133525_coupon_revision_notifications.sql') + read('../../supabase/migrations/20261222134739_coupon_audience_delta_notifications.sql') + read('../../supabase/migrations/20261222140149_unify_coupon_activation_notifications.sql')).toLowerCase();
  assert.ok(revision.includes('private.dispatch_coupon_offer'));
  assert.ok(revision.includes("'promotion:coupon:'||p_coupon_kind||':'||p_coupon_id::text||':'||p_revision"));
  assert.ok(revision.includes("'عرض جديد متاح لك'"));
  assert.ok(revision.includes('after update on public.book_coupons'));
  assert.ok(revision.includes('after update on public.subscription_coupons'));
  assert.ok(revision.includes('after insert or update on public.coupon_audience_rules'));
  assert.ok(revision.includes('dispatch_coupon_offer_to_users'));
  assert.ok(revision.includes('v_added_ids'));
  assert.ok(revision.includes('v_removed_ids'));
  assert.ok(revision.includes("to_jsonb(new)-'updated_at'"));
  assert.ok(revision.includes("where audience_mode='legacy_all'"));
  assert.ok(revision.includes('gen_random_uuid()::text'));
  assert.ok(revision.includes("v_expires<=now()"));
  assert.ok(revision.includes('v_max_uses is not null and v_used>=v_max_uses'));
  assert.ok(revision.includes("v_rule.audience_mode in ('all_professionals','legacy_all')"));
});

test('coupon edits notify the current audience first, then only newly added audience members', () => {
  const couponIndex = adminBooks.indexOf('await saveCouponRecord();');
  const audienceIndex = adminBooks.indexOf('await saveAudience(savedCouponId);', couponIndex);
  assert.ok(couponIndex >= 0 && audienceIndex > couponIndex);
  const revision = read('../../supabase/migrations/20261222134739_coupon_audience_delta_notifications.sql').toLowerCase();
  assert.ok(revision.includes('from unnest(v_new_ids) x where not (x=any(v_old_ids))'));
  assert.ok(revision.includes('from unnest(v_old_ids) x where not (x=any(v_new_ids))'));
});


test('administrator copies are included for coupon, referral, and loyalty notifications without changing targeting', () => {
  const adminMigration = read('../../supabase/migrations/20261222141841_admin_promotion_notifications.sql').toLowerCase();
  assert.ok(adminMigration.includes("p.account_type='professional' and p.role='admin'"));
  assert.ok(adminMigration.includes("p.account_type='professional'\n on conflict(recipient_id,source_key) do nothing"));
  assert.ok(adminMigration.includes("v_ids:=array(select distinct x from unnest(coalesce(v_ids,'{}'::uuid[])||coalesce(v_admin_ids,'{}'::uuid[])) x)"));
  assert.equal((adminMigration.match(/v_ids:=array\(select distinct x from unnest/g) || []).length, 3);
  assert.ok(adminMigration.includes("p.account_type='professional' and coalesce(p.role,'')<>'admin'"));
  assert.ok(adminMigration.includes("p.id=any(coalesce(v_rule.included_user_ids,'{}'::uuid[]))"));
  assert.ok(adminMigration.includes("p.id=any(coalesce(v_rule.excluded_user_ids,'{}'::uuid[]))"));
});
