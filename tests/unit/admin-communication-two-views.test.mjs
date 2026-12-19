import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const communication = readFileSync(new URL('../../js/admin-communication.js', import.meta.url), 'utf8');
const admin = readFileSync(new URL('../../js/admin.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../css/admin-communication.css', import.meta.url), 'utf8');

test('communication center exposes exactly two primary views', () => {
  assert.equal((html.match(/data-communication-view=/g) || []).length, 2);
  assert.match(html, /data-communication-view="compose">طريقة النشر/);
  assert.match(html, /data-communication-view="management">المنشورة/);
  assert.equal((html.match(/id="communicationViewCompose"/g) || []).length, 1);
  assert.equal((html.match(/id="communicationViewManagement"/g) || []).length, 1);
});

test('publisher and management content remain in their respective views', () => {
  const composeStart = html.indexOf('id="communicationViewCompose"');
  const managementStart = html.indexOf('id="communicationViewManagement"');
  const composeEnd = html.indexOf('</section>', composeStart);
  assert.ok(composeStart >= 0 && managementStart > composeStart);
  assert.ok(html.slice(composeStart, managementStart).includes('id="communicationCampaignForm"'));
  assert.ok(html.slice(managementStart).includes('id="announcementList"'));
  assert.ok(html.slice(managementStart).includes('id="communicationHistory"'));
  assert.equal((html.match(/id="announcementList"/g) || []).length, 1);
  assert.equal((html.match(/id="communicationHistory"/g) || []).length, 1);
  assert.ok(composeEnd > composeStart);
});

test('management data loads only when its view is selected', () => {
  assert.match(admin, /function switchCommunicationView\(view\)/);
  assert.match(admin, /if\(!compose\)\s*\{\s*window\.DPAdminCommunication\?\.loadHistory/);
  assert.match(communication, /window\.DPAdminCommunication=\{load,loadHistory,openAnnouncementComposer\}/);
  assert.match(communication, /try\{await loadCoupons\(\);renderRecipientResults/);
});

test('two-view styles are scoped to the communication workspace', () => {
  assert.match(css, /#tab-communication \.communication-view-tabs/);
  assert.match(css, /#tab-communication \.communication-view-panel\[hidden\]/);
  assert.doesNotMatch(css, /#tab-communication \.communication-workspace-grid/);
});
