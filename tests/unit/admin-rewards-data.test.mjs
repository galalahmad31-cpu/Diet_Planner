import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../js/admin-rewards.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../../css/rewards.css', import.meta.url), 'utf8');
const adminHtml = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const rewardsClient = readFileSync(new URL('../../js/rewards.js', import.meta.url), 'utf8');
const subscriptionPlans = readFileSync(new URL('../../js/subscription-plans.js', import.meta.url), 'utf8');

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

test('invitee reward workspace uses the full content width instead of a half-width nested grid', () => {
  assert.match(styles, /\.promotion-invitee-settings\{display:block;width:100%;min-width:0\}/);
  assert.match(styles, /\.rewards-invitee-config\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.match(styles, /grid-template-columns:minmax\(0,1\.25fr\) minmax\(130px,\.8fr\) minmax\(160px,\.9fr\) 76px/);
  assert.match(styles, /\.rewards-invitee-config>\.rewards-save-bar\{display:flex;justify-content:flex-start;position:static/);
});

test('rewards admin workspace has a unified responsive front-end layout', () => {
  assert.ok(adminHtml.includes('css/rewards.css?v=20261222-rewards-workspace-v8'));
  assert.match(styles, /#promotionRewardsPanel\{display:block;width:100%;max-width:none;min-width:0;box-sizing:border-box;margin:0;padding:clamp\(10px,2vw,20px\);color:var\(--dp-text,#263238\)\}/);
  assert.match(styles, /@media\(max-width:760px\)/);
  assert.match(styles, /#promotionRewardsPanel \.rewards-invitee-row/);
});

test('referral and invitee settings are separate responsive cards with a working independent save action', () => {
  assert.match(styles, /\.promotion-referral-settings,[\s\S]*?border:1px solid var\(--dp-border/);
  assert.match(styles, /\.promotion-invitee-settings,[\s\S]*?border:1px solid var\(--dp-border/);
  assert.match(styles, /\.rewards-invitee-row\{display:grid;grid-template-columns:minmax\(0,1\.25fr\)/);
  assert.match(styles, /@media\(max-width:760px\)/);
  assert.ok(adminHtml.includes('css/rewards.css?v=20261222-rewards-workspace-v8'));
  assert.match(adminHtml, /id="rewardInviteeSettingsSave" type="button"/);
  assert.match(source, /rewardInviteeSettingsSave'\)\.addEventListener\('click',\(\)=>saveSettings/);
});

test('referral settings and invitee rewards span the full settings grid width', () => {
  assert.match(styles, /\.rewards-form-grid>\.promotion-referral-settings,[\s\S]*?grid-column:1\/-1/);
  assert.match(styles, /\.rewards-form-grid>\.promotion-invitee-settings\{[\s\S]*?width:100%/);
  assert.match(adminHtml, /css\/rewards\.css\?v=20261222-rewards-workspace-v8/);
});
