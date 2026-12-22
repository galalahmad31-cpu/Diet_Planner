import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rewards = readFileSync(new URL('../../js/rewards.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../../css/rewards.css', import.meta.url), 'utf8');
const memberStyles = readFileSync(new URL('../../css/member-rewards.css', import.meta.url), 'utf8');
const adminRewards = readFileSync(new URL('../../js/admin-rewards.js', import.meta.url), 'utf8');
const dashboardMigration = readFileSync(new URL('../../supabase/migrations/20261222180000_explain_referral_benefits_on_dashboard.sql', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../../supabase/migrations/20261222105226_expose_invitee_coupon_targets.sql', import.meta.url), 'utf8');
const profile = readFileSync(new URL('../../profile.html', import.meta.url), 'utf8');

test('invitee offer explicitly identifies eligible subscription plans and validity', () => {
  assert.match(rewards, /benefit\.applies_to_all/);
  assert.match(rewards, /benefit\.target_items/);
  assert.match(rewards, /جميع باقات الاشتراك المدفوعة/);
  assert.match(rewards, /لا توجد باقات مؤهلة حاليًا/);
  assert.match(rewards, /آخر موعد للاستخدام/);
  assert.match(rewards, /سيُتحقق من الكوبون ويُطبق الخصم تلقائيًا/);
});

test('issued rewards show target scope and status without inventing eligible products', () => {
  assert.match(rewards, /rewardRuleTargetLabel/);
  assert.match(rewards, /يسري على:/);
  assert.match(rewards, /function rewardStatus/);
  assert.match(rewards, /function renderProgress/);
  assert.match(rewards, /خصم على الكتب المدفوعة/);
  assert.match(rewards, /خصم على باقات الاشتراك المدفوعة/);
});

test('invitee benefit RPC returns exact coupon scope from coupon-plan relations', () => {
  assert.match(migration, /c\.applies_to_all/);
  assert.match(migration, /subscription_coupon_plans/);
  assert.match(migration, /subscription_plans/);
  assert.match(migration, /'target_items'/);
  assert.match(migration, /auth\.uid\(\)/);
});

test('profile does not duplicate the offers summary strip above the rewards page', () => {
  assert.doesNotMatch(profile, /profileRewardsOverview|dp-rewards-overview/);
  assert.doesNotMatch(rewards, /renderRewardsOverview|openProfileRewards/);
  assert.doesNotMatch(styles, /dp-rewards-overview|profile-rewards-overview-host/);
  assert.match(profile, /id="profileTabRewards"[^>]*data-profile-tab="rewards"/);
  assert.match(profile, /id="profilePanelRewards"/);
});

test('offers page styling stays within the existing rewards stylesheet', () => {
  assert.match(styles, /\.my-rewards-benefit-value/);
  assert.match(styles, /\.my-rewards-facts/);
  assert.match(styles, /@media\(max-width:600px\)/);
  assert.equal((profile.match(/id="myRewardsContent"/g) || []).length, 1);
});

test('referral progress is counted independently for the qualifying subscription plan', () => {
  assert.match(rewards, /data\?\.referral_counts\?\.\[planId\]/);
  assert.match(rewards, /qualifying_plan_name/);
  assert.match(rewards, /أي باقة/);
  assert.match(rewards, /عندما يشترك/);
  assert.match(rewards, /أشخاص من خلال رابط دعوتك في/);
  assert.match(rewards, /يُستخدم كوبونك على/);
  assert.match(profile, /css\/member-rewards\.css\?v=20261222-referral-benefit-clarity-v1/);
});

test('referral terms distinguish the inviter reward from the new-member discount', () => {
  assert.match(rewards, /مكافأة صاحب الدعوة/);
  assert.match(rewards, /مكافأة المشترك الجديد/);
  assert.match(rewards, /خصم الانضمام/);
  assert.match(rewards, /data\?\.invitee_rewards/);
  assert.match(rewards, /target_applies_to_all/);
  assert.match(rewards, /target_items/);
  assert.match(dashboardMigration, /'invitee_rewards',v_invitee_rewards/);
  assert.match(dashboardMigration, /'discount_percent',r\.discount_percent/);
  assert.match(memberStyles, /my-rewards-referral-explainer/);
  assert.match(adminRewards, /صاحب الدعوة/);
});

test('referral benefits are grouped into one owner card and one new-member card', () => {
  const renderer = rewards.slice(rewards.indexOf('function renderReferralBenefits'), rewards.indexOf('function renderRewards'));
  assert.equal((renderer.match(/<h4>مكافأة صاحب الدعوة<\/h4>/g) || []).length, 1);
  assert.equal((renderer.match(/<h4>مكافأة المشترك الجديد<\/h4>/g) || []).length, 1);
  assert.match(renderer, /ownerBenefits \+ '<\/ul><\/article>'/);
  assert.match(renderer, /newMember \+ '<\/ul><\/article>/);
  assert.match(renderer, /<li><strong>' \+ escapeHTML\(plan\)/);
  assert.match(memberStyles, /my-rewards-referral-benefit li:last-child/);
});
