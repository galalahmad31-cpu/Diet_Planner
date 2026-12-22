import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const admin = readFileSync(new URL('../../js/admin-rewards.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../css/promotions-workspace.css', import.meta.url), 'utf8');

test('workspace initialization resolves the actual tab element by its DOM id', () => {
  assert.match(admin, /const root=\$\('tab-coupons'\)/);
  assert.doesNotMatch(admin, /const root=\$\('#tab-coupons'\)/);
});

test('promotions workspace creates the requested four primary sections and search', () => {
  for (const label of ['الكوبونات','الإحالات','الولاء','السجلات']) assert.ok(admin.includes(label));
  assert.match(admin, /promotionAdminSearch/);
  assert.match(admin, /data-promotion-view="records"/);
});

test('coupon administration has separate management, coupon list and usage history views', () => {
  for (const label of ['إدارة الكوبون','سجل استخدام الكوبونات']) assert.ok(admin.includes(label));
  assert.match(admin, /dataset.couponPanel='manage'/);
  assert.match(admin, /dataset.couponPanel='list'/);
  assert.match(admin, /dataset.couponPanel='uses'/);
});

test('referral reward views omit duplicate referral settings and retain invitee/referrer and loyalty views', () => {
  for (const label of ['إعدادات الإحالات','مكافأة المشترك الجديد','مكافأة صاحب الدعوة','إعدادات الولاء','مكافأة الولاء']) assert.ok(admin.includes(label));
  assert.match(admin, /data-referral-subview=\"settings\"/);
  assert.match(admin, /dataset.referralPanel='invitee'/);
  assert.match(admin, /dataset.referralPanel='referrer'/);
  assert.match(admin, /dataset.loyaltyPanel='benefit'/);
});

test('workspace styling stays compact and responsive', () => {
  assert.match(css, /font-size:17px/);
  assert.match(css, /@media\(max-width:700px\)/);
  assert.match(html, /css\/promotions-workspace\.css/);
});

test('workspace startup handles scripts loaded before or after DOMContentLoaded', () => {
  assert.match(admin, /if\(document\.readyState==='loading'\)document\.addEventListener\('DOMContentLoaded',startAdminRewards/);
  assert.match(admin, /else startAdminRewards\(\)/);
  assert.match(admin, /root\.querySelector\('\.promotion-subnav'\)\?\.remove\(\)/);
});

test('all ID helper calls use bare IDs, never CSS selector prefixes', () => {
  assert.doesNotMatch(admin, /\$\(['"]#[^'"]+['"]\)/);
  assert.match(admin, /rewardsPanel=\$\('promotionRewardsPanel'\)/);
});

test('workspace initialization does not mark itself ready before setup completes', () => {
  const init = admin.slice(admin.indexOf('function initPromotionWorkspace'), admin.indexOf('function bind()'));
  assert.ok(init.indexOf("root.dataset.workspaceReady='true'") > init.indexOf("setPrimary('coupons');setCoupon('manage')"));
});
