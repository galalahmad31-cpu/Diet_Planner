import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../profile.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../css/profile.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../js/profile.js', import.meta.url), 'utf8');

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
