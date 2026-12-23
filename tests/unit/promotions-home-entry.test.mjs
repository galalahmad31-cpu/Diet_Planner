import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../../js/app-dashboard.js', import.meta.url), 'utf8');
const homeCss = readFileSync(new URL('../../css/home-shell.css', import.meta.url), 'utf8');
const profile = readFileSync(new URL('../../profile.html', import.meta.url), 'utf8');
const rewards = readFileSync(new URL('../../js/rewards.js', import.meta.url), 'utf8');

test('offers and rewards entry is a single home link to the rewards panel', () => {
  assert.equal((app.match(/id="dashboardPromotionsSection"/g) || []).length, 1);
  assert.match(app, /href="profile\.html#rewards"/);
  assert.match(app, /العروض والمكافآت/);
  assert.match(dashboard, /loadProfessionalPromotionsEntry/);
  assert.match(dashboard, /account_type/);
  assert.match(homeCss, /\.dp-promotions-entry\[hidden\]/);
});

test('profile uses one consistent offers and rewards label', () => {
  assert.match(profile, /<span>العروض والمكافآت<\/span>/);
  assert.match(profile, /<h2[^>]*>العروض والمكافآت<\/h2>/);
  assert.doesNotMatch(profile, /الولاء والإحالات|برنامج الولاء والإحالات/);
});

test('home entry opens the rewards tab after its visibility is confirmed', () => {
  assert.match(rewards, /location\.hash === '#rewards'\) \$\('profileTabRewards'\)\?\.click\(\)/);
});

test('professional dashboard lists active subscription plan names as direct plan links', () => {
  assert.equal((app.match(/id="dashboardSubscriptionPlansSection"/g) || []).length, 1);
  assert.match(app, /id="dashboardSubscriptionPlansList"/);
  assert.match(dashboard, /loadProfessionalSubscriptionPlans/);
  assert.match(dashboard, /from\("subscription_plans"\)/);
  assert.match(dashboard, /select\("id,name"\)/);
  assert.match(dashboard, /eq\("is_active", true\)/);
  assert.match(dashboard, /profile\.html\?plan=/);
  assert.match(dashboard, /encodeURIComponent\(String\(plan\.id\)\)/);
  assert.match(homeCss, /\.dp-subscription-plans-entry\[hidden\]/);
});

test('subscription plans section appears after announcements on the professional dashboard', () => {
  const announcementsIndex = app.indexOf('id="dashboardAnnouncementsSection"');
  const plansIndex = app.indexOf('id="dashboardSubscriptionPlansSection"');
  const footerIndex = app.indexOf('<footer class="py-8 text-center">');
  assert.ok(announcementsIndex >= 0 && plansIndex > announcementsIndex && footerIndex > plansIndex);
});

test('home notification center shows only the newest three unread notifications', () => {
  const loaderStart = dashboard.indexOf('async function loadDashboardNotifications');
  const loaderEnd = dashboard.indexOf('function ', loaderStart + 20);
  const loader = dashboard.slice(loaderStart, loaderEnd > loaderStart ? loaderEnd : undefined);
  assert.match(loader, /\.eq\("recipient_id", user\.id\)\s*\.is\("read_at", null\)\s*\.order\("created_at", \{ ascending: false \}\)\s*\.limit\(3\)/);
  assert.match(loader, /\.is\("read_at", null\)/);
  assert.match(loader, /countResult\.count \|\| 0/);
  assert.match(app, /أحدث 3 إشعارات غير مقروءة/);
});
