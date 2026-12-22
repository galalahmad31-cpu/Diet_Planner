import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../js/admin-rewards.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../../css/rewards.css', import.meta.url), 'utf8');
const promotionsStyles = readFileSync(new URL('../../css/promotions-workspace.css', import.meta.url), 'utf8');
const adminHtml = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const rewardsClient = readFileSync(new URL('../../js/rewards.js', import.meta.url), 'utf8');
const subscriptionPlans = readFileSync(new URL('../../js/subscription-plans.js', import.meta.url), 'utf8');
const referralRuleScopeMigration = readFileSync(new URL('../../supabase/migrations/20261222165647_reward_rules_unique_per_qualifying_plan.sql', import.meta.url), 'utf8');
const rewardAudienceDashboardMigration = readFileSync(new URL('../../supabase/migrations/20261222170226_apply_reward_audience_modes_to_user_dashboards.sql', import.meta.url), 'utf8');


test('reward administration uses exact database totals instead of presenting capped rows as totals', () => {
  assert.match(source, /select\('id',\s*\{count:\s*'exact',\s*head:\s*true\}\)/);
  assert.match(source, /state\.referralTotal=results\[6\]\.count\|\|0/);
  assert.match(source, /state\.rewardTotal=results\[7\]\.count\|\|0/);
  assert.match(source, /إجمالي الإحالات',state\.referralTotal/);
});

test('reward coupon lookup is assembled once from both product-specific coupon tables', () => {
  assert.equal((source.match(/state\.coupons=\[\.\.\.coupons/g) || []).length, 1);
  assert.match(source, /bookCoupons\.data\|\|\[\]/);
});

test('reward settings validate the shared referral cap regardless of which settings form submits', () => {
  assert.match(source, /if\(referrals&&max!==null&&\(!Number\.isInteger\(max\)\|\|max<1\)\)/);
});

test('referral reward rules expose edit and activate/pause actions without duplicate settings navigation', () => {
  assert.match(source, /data-toggle-rule/);
  assert.match(source, /data-edit-rule/);
  assert.match(source, /async function toggleRule/);
  assert.match(source, /data-referral-subview="referrer"/);
  assert.match(source, /data-referral-subview="settings"/);
  assert.match(source, /إيقاف/);
  assert.match(source, /تفعيل/);
});

test('referral reward rules are qualified by a subscription plan independently of reward coupon targets', () => {
  assert.match(source, /rewardQualifyingPlan/);
  assert.match(source, /qualifying_plan_id:type==='referral'/);
  assert.match(source, /state\.plans\.find\(p=>p\.id===r\.qualifying_plan_id\)/);
  assert.match(source, /rewardQualifyingPlan/);
});


test('reward audiences support all six account and activity scopes', () => {
  for (const mode of ['all_users','all_professionals','all_patients','active_professionals','active_patients','selected']) {
    assert.ok(source.includes(mode), 'missing audience mode: '+mode);
  }
  assert.ok(source.includes('account_type'));
  assert.ok(source.includes('state.activeUsers.has(u.id)'));
  assert.ok(source.includes(".eq('status','paid')"));
  assert.ok(source.includes(".lte('start_date'"));
  assert.ok(source.includes(".gte('expiry_date'"));
});

test('invitee rewards are configured independently per plan with manual expiry', () => {
  assert.match(adminHtml, /id="inviteeRewardRows"/);
  assert.match(adminHtml, /id="addInviteeReward"/);
  assert.match(source, /referral_invitee_rewards/);
  assert.match(source, /referral_invitee_reward_rules/);
  assert.match(adminHtml, /id="rewardInviteeSettingsSave"/);
  assert.doesNotMatch(adminHtml, /id="referralInviteeDiscount"|id="referralInviteePlans"/);
});
test('reward rules use list activation controls instead of duplicate checkboxes', () => {
  assert.doesNotMatch(adminHtml, /id="rewardRuleActive"|id="loyaltyRuleActive"/);
  assert.match(source, /state\.rules\.find\(rule=>rule\.id===state\.editing\[type\]\)\?\.is_active/);
});
test('invitee coupons are selected by the checkout subscription plan', () => {
  assert.match(subscriptionPlans, /get_my_referral_invitee_coupon/);
  assert.match(rewardsClient, /get_my_referral_invitee_benefits/);
});

test('hidden invitee reward editor does not block settings-form submission', () => {
  assert.doesNotMatch(source, /data-invitee-field="(?:plan_id|discount_percent|validity_days)"[^>]*required/);
  assert.match(source, /validity_days:30/);
});

test('rewards admin workspace uses one full-width responsive layout layer', () => {
  assert.ok(adminHtml.includes('css/rewards.css?v=20261222-rewards-workspace-v10'));
  assert.match(styles, /#tab-coupons\{width:100%;min-width:0;max-width:none;box-sizing:border-box\}/);
  assert.match(styles, /#tab-coupons \[data-promotion-panel="rewards"\]\{display:block;width:100%;min-width:0;max-width:none;box-sizing:border-box\}/);
  assert.match(styles, /#promotionRewardsPanel\{display:block;width:100%;max-width:none;min-width:0;box-sizing:border-box/);
  assert.match(styles, /#promotionRewardsPanel \.rewards-form-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(styles, /@media\(max-width:760px\)/);
});

test('invitee reward editor is a single full-width section with responsive rows and independent save', () => {
  assert.match(adminHtml, /<section class="wide rewards-invitee-config"/);
  assert.match(adminHtml, /id="inviteeRewardRows" class="rewards-invitee-rows"/);
  assert.match(adminHtml, /id="rewardInviteeSettingsSave" type="button"/);
  assert.match(styles, /#promotionRewardsPanel \.rewards-form-grid>\.wide\{grid-column:1\/-1/);
  assert.match(styles, /#promotionRewardsPanel \.rewards-invitee-row\{display:grid;grid-template-columns:minmax\(0,1\.25fr\)/);
  assert.match(styles, /#promotionRewardsPanel \.rewards-invitee-config>\.rewards-save-bar\{display:flex;position:static/);
  assert.match(source, /rewardInviteeSettingsSave'\)\.addEventListener\('click',\(\)=>saveSettings/);
});

test('obsolete half-width promotion wrappers are not retained in the rewards stylesheet', () => {
  assert.doesNotMatch(promotionsStyles, /\.promotion-referral-settings|\.promotion-invitee-settings/);
});

test('referral milestones are unique within each qualifying plan, not globally', () => {
  assert.match(referralRuleScopeMigration, /drop constraint if exists reward_rules_rule_type_threshold_value_key/i);
  assert.match(referralRuleScopeMigration, /create unique index if not exists reward_rules_scope_threshold_unique_idx/i);
  assert.match(referralRuleScopeMigration, /coalesce\(qualifying_plan_id,\s*'00000000-0000-0000-0000-000000000000'::uuid\)/i);
});

test('professional reward dashboards use centralized eligibility for every audience mode', () => {
  assert.match(rewardAudienceDashboardMigration, /get_my_rewards_dashboard/i);
  assert.match(rewardAudienceDashboardMigration, /get_my_promotions_summary/i);
  assert.match(rewardAudienceDashboardMigration, /private\.reward_audience_allows\(v_user,v_settings\.audience_mode,v_settings\.allowed_referrer_ids\)/i);
  assert.match(rewardAudienceDashboardMigration, /private\.reward_audience_allows\(v_user,v_settings\.loyalty_audience_mode,v_settings\.loyalty_allowed_user_ids\)/i);
});
