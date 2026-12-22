import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const migration = read('../../supabase/migrations/20261222123913_centralize_promotion_notifications.sql').toLowerCase();
const eventTypes = read('../../supabase/migrations/20261222124156_extend_notification_event_types_for_promotions.sql').toLowerCase();
const activation = read('../../supabase/migrations/20261222130000_notify_reward_programs_on_activation_only.sql').toLowerCase();
const summaryMigration = read('../../supabase/migrations/20261222130500_add_readonly_promotions_summary.sql').toLowerCase();
const rewards = read('../../js/rewards.js');
const notifications = read('../../js/notifications.js');
const profile = read('../../profile.html');
const dashboardPage = read('../../app.html');
const dashboard = read('../../js/app-dashboard.js');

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
  assert.ok(migration.includes("new.audience_mode='legacy_all' then return new"));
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

test('specialist workspace has one compact entry point driven by existing rewards data', () => {
  assert.ok(profile.includes('id="profileRewardsOverview"'));
  assert.ok(rewards.includes('renderRewardsOverview(data, offers, inviteeBenefit)'));
  assert.ok(rewards.includes('get_my_available_coupons'));
  assert.ok(rewards.includes('get_my_rewards_dashboard'));
});

test('specialist home shows personalized promotion and reward status without creating a second inbox', () => {
  assert.ok(dashboardPage.includes('id="dashboardPromotionsStatus"'));
  assert.ok(dashboard.includes('get_my_available_coupons'));
  assert.ok(dashboard.includes('get_my_referral_invitee_benefit'));
  assert.ok(dashboard.includes('get_my_promotions_summary'));
  assert.ok(summaryMigration.includes('create or replace function public.get_my_promotions_summary()'));
  assert.ok(summaryMigration.includes('get_my_available_coupons'));
  assert.ok(summaryMigration.includes('get_my_referral_invitee_benefit'));
  assert.ok(summaryMigration.includes('grant execute on function public.get_my_promotions_summary() to authenticated'));
  assert.ok(dashboard.includes('get_my_promotions_summary'));
  assert.ok(dashboard.includes('promotion_offer'));
  assert.ok(dashboard.includes('referral_program_enabled'));
  assert.ok(dashboard.includes('loyalty_program_enabled'));
  assert.doesNotThrow(() => new vm.Script(dashboard));
});

test('promotion notifications open the existing rewards page and scripts parse', () => {
  assert.ok(notifications.includes('profile.html#rewards'));
  assert.ok(notifications.includes("'promotion_offer'"));
  assert.doesNotThrow(() => new vm.Script(rewards));
  assert.doesNotThrow(() => new vm.Script(notifications));
});
