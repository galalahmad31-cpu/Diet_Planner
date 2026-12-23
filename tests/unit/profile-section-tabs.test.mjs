import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../profile.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../css/profile.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../js/profile.js', import.meta.url), 'utf8');
const auth = readFileSync(new URL('../../js/auth-access.js', import.meta.url), 'utf8');
const profileCss = css;
const appHeaderCss = readFileSync(new URL('../../css/app-header.css', import.meta.url), 'utf8');

test('profile page has exactly three accessible section tabs and matching panels', () => {
  const tabs = [...html.matchAll(/data-profile-tab="(doctor|subscription|plans)"/g)].map((match) => match[1]);
  const panels = [...html.matchAll(/id="profilePanel(Doctor|Subscription|Plans)"/g)].map((match) => match[1].toLowerCase());
  assert.deepEqual(tabs, ['doctor', 'subscription', 'plans']);
  assert.deepEqual(panels, ['doctor', 'subscription', 'plans']);
  assert.match(html, /role="tablist"/);
  assert.match(html, /role="tabpanel"/);
  assert.match(html, /id="profilePanelSubscription"[^>]*hidden/);
  assert.match(html, /id="profilePanelPlans"[^>]*hidden/);
});

test('profile panels are exclusive and tab state is managed centrally', () => {
  assert.match(css, /\.profile-tab-panel\[hidden\]\{display:none!important\}/);
  assert.match(js, /function activateProfileTab\(/);
  assert.match(js, /panel\.hidden = panel\.id !== selected\.getAttribute\('aria-controls'\)/);
  assert.match(js, /function bindProfileTabs\(/);
  assert.match(js, /ArrowLeft.*ArrowRight.*Home.*End/);
});

test('profile shell appears after session lookup without waiting for profile, subscription, and plans', () => {
  assert.match(js, /function hidePageLoader\(\)/);
  assert.match(js, /function withRequestTimeout\(/);
  assert.match(js, /controller\.abort\(\)/);
  assert.match(js, /access\.getCurrentUser\(\)/);
  assert.match(js, /hidePageLoader\(\);\s*\/\/ Independent requests: a slow section must not block the rest of the page\./);
  assert.match(js, /Promise\.allSettled\(\[\s*loadProfile\(\),\s*loadSubscription\(\),\s*loadPlans\(\)\s*\]\)/);
  assert.doesNotMatch(js, /await Promise\.all\(\[loadProfile\(\), loadSubscription\(\), loadPlans\(\)\]\)/);
});

test('profile data requests have bounded loading time and recover independently', () => {
  assert.match(js, /'تحميل بيانات الملف الشخصي'/);
  assert.match(js, /'تحميل حالة الاشتراك'/);
  assert.match(js, /'تحميل خطط الاشتراك'/);
  assert.match(js, /state\.subscriptionsLoaded = true;\s*setSubscriptionStatus\(\s*'تعذر التحميل'/);
  assert.match(js, /تعذر تحميل خطط الاشتراك/);
});

test('new professional registrations open subscription plans while existing professionals keep profile default', () => {
  assert.match(auth, /async function checkUserAccess\(session, \{ isNewRegistration = false \} = \{\}\)/);
  assert.match(auth, /checkUserAccess\(data\.session, \{ isNewRegistration: true \}\)/);
  assert.match(auth, /window\.location\.replace\(isNewRegistration \? "profile\.html#plans" : "profile\.html"\)/);
  assert.ok(auth.includes('const callbackAge = Date.now() - Date.parse(session.user.created_at || "")'));
  assert.ok(auth.includes('get("oauth_account_type") === "professional"'));
  assert.ok(auth.includes('callbackAge < 15 * 60 * 1000'));
  assert.match(js, /const requestedTab = window\.location\.hash\.slice\(1\)/);
  assert.match(js, /\['doctor', 'subscription', 'plans'\]\.includes\(requestedTab\) \? requestedTab : 'doctor'/);
});

test('active professionals and patients retain their existing destinations', () => {
  assert.match(auth, /if \(active === true\)[\s\S]*window\.location\.replace\("app\.html"\)/);
  assert.match(auth, /if \(accountType === "patient"\)[\s\S]*window\.location\.replace\("patient-portal\.html"\)/);
});

test('subscription modal is layered above the shared app header', () => {
  const modalStart = profileCss.indexOf('.profile-subscribe-overlay{');
  const modalEnd = profileCss.indexOf('.profile-subscribe-panel{', modalStart);
  const overlay = profileCss.slice(modalStart, modalEnd);
  assert.match(overlay, /z-index:\s*11000/);
  assert.match(appHeaderCss, /z-index:10000/);
});
