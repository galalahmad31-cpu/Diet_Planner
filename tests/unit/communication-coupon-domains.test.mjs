import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const communication = readFileSync(new URL('../../js/admin-communication.js', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../../supabase/migrations/20261219210429_unify_book_and_subscription_coupon_campaigns.sql', import.meta.url), 'utf8');
const hardening = readFileSync(new URL('../../supabase/migrations/20261219210500_harden_multi_coupon_campaign_validation.sql', import.meta.url), 'utf8');
const notifications = readFileSync(new URL('../../js/notifications.js', import.meta.url), 'utf8');
const patientNotifications = readFileSync(new URL('../../js/patient-notifications.js', import.meta.url), 'utf8');

test('communication center loads both active coupon domains into one typed selector', () => {
  assert.match(communication, /from\("book_coupons"\)/);
  assert.match(communication, /from\("subscription_coupons"\)/);
  assert.match(communication, /kind:"book"/);
  assert.match(communication, /kind:"subscription"/);
  assert.match(communication, /p_coupon_type:p_couponType/);
});

test('campaign migration stores coupon domains with separate foreign keys', () => {
  assert.match(migration, /book_coupon_id uuid/);
  assert.match(migration, /subscription_coupon_id uuid/);
  assert.match(migration, /coupon_code_snapshot text/);
  assert.match(migration, /admin_subscription_offer/);
  assert.match(migration, /public\.subscription_coupon_uses/);
});

test('database campaign validation rejects missing coupon type and preserves complete coupon code', () => {
  assert.match(hardening, /p_coupon_id is not null and \(p_coupon_type is null or p_coupon_type not in \('book','subscription'\)\)/);
  assert.match(hardening, /char_length\(v_body\)\+char_length\(v_suffix\)>500/);
  assert.match(hardening, /v_body := v_body \|\| v_suffix/);
});

test('subscription coupon notifications open the subscription plans for both account surfaces', () => {
  assert.match(notifications, /eventType === "admin_subscription_offer"[\s\S]*?profile\.html#profilePlansTitle/);
  assert.match(patientNotifications, /admin_subscription_offer: "fa-tag"/);
  assert.match(patientNotifications, /type === "admin_subscription_offer"\) return "profile\.html#profilePlansTitle"/);
});
