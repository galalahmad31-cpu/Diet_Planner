import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rewards = readFileSync(new URL('../../js/rewards.js', import.meta.url), 'utf8');
const plans = readFileSync(new URL('../../js/subscription-plans.js', import.meta.url), 'utf8');
const profile = readFileSync(new URL('../../profile.html', import.meta.url), 'utf8');

test('member rewards dashboard loads and displays the invitee benefit independently', () => {
  assert.match(rewards, /get_my_referral_invitee_benefit/);
  assert.match(rewards, /function renderInviteeBenefit\(benefits\)/);
  assert.match(rewards, /خصم الانضمام للمشترك الجديد/);
  assert.match(rewards, /hasInviteeBenefit/);
  assert.match(rewards, /خصم الانضمام/);
});

test('subscription flow automatically previews an eligible invitee coupon', () => {
  assert.match(plans, /async function loadReferralInviteeCoupon\(planId\)/);
  assert.match(plans, /await applySubscriptionCoupon\(\)/);
  assert.match(plans, /تم تفعيل خصم الدعوة تلقائيًا/);
  assert.match(plans, /loadReferralInviteeCoupon\(plan\.id\)/);
});

test('profile page requests the refreshed reward and subscription scripts', () => {
  assert.match(profile, /js\/rewards\.js\?v=20261222-grouped-referral-benefits-v1/);
  assert.match(profile, /js\/subscription-plans\.js\?v=20261222-plan-invitee-coupon-v1/);
});
