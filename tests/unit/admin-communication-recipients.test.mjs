import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, js, migration, adminJs, announcementMigration] = await Promise.all([
  readFile(new URL('../../admin.html', import.meta.url), 'utf8'),
  readFile(new URL('../../js/admin-communication.js', import.meta.url), 'utf8'),
  readFile(new URL('../../supabase/migrations/20261219210000_add_selected_communication_recipients.sql', import.meta.url), 'utf8'),
  readFile(new URL('../../js/admin.js', import.meta.url), 'utf8'),
  readFile(new URL('../../supabase/migrations/20261219230000_unify_announcement_notification_delivery.sql', import.meta.url), 'utf8')
]);

test('communication center exposes a searchable multi-recipient audience', () => {
  assert.match(html, /<option value="selected_users">أشخاص محددون<\/option>/);
  assert.match(html, /id="communicationRecipientSearch"/);
  assert.match(html, /id="communicationRecipientResults"/);
  assert.match(html, /id="communicationSelectedRecipients"/);
  assert.match(html, /admin-communication\.css\?v=20261219-multi-recipients-v1/);
  assert.match(html, /admin-communication\.js\?v=20261219-multi-recipients-v1/);
});

test('recipient search excludes administrators and selection is bounded and removable', () => {
  assert.match(js, /from\("profiles"\)[\s\S]*?\.neq\("role", "admin"\)/);
  assert.match(js, /selectedRecipients\.size >= 500/);
  assert.match(js, /data-remove-recipient/);
  assert.match(js, /data-add-recipient/);
  assert.match(js, /selectedRecipients\.clear\(\)/);
});

test('campaign RPC receives the explicit recipient IDs only for selected-users campaigns', () => {
  assert.match(js, /audience === "selected_users" \? \[\.\.\.selectedRecipients\.keys\(\)\] : null/);
  assert.match(js, /p_recipient_ids: recipientIds/);
  assert.match(js, /recipientIds\.length/);
});

test('database validates selected recipients and keeps campaign delivery admin-only', () => {
  assert.match(migration, /'selected_users'/);
  assert.match(migration, /cardinality\(p_recipient_ids\) > 500/);
  assert.match(migration, /p\.role <> 'admin'/);
  assert.match(migration, /p\.id = any\(p_recipient_ids\)/);
  assert.match(migration, /public\.is_admin\(\)/);
  assert.match(migration, /revoke all on function public\.admin_send_communication_campaign\(text,text,text,uuid,uuid\[\]\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.admin_send_communication_campaign\(text,text,text,uuid,uuid\[\]\) to authenticated/i);
});


test('announcement publishing uses one atomic RPC for persistence and optional notification delivery', () => {
  const saveBlock = adminJs.slice(adminJs.indexOf('async function saveAnnouncement(event,id){'), adminJs.indexOf('function deleteAnnouncement(id){'));
  assert.match(saveBlock, /sb\.rpc\('admin_publish_announcement'/);
  assert.doesNotMatch(saveBlock, /\.from\(['"]announcements['"]\)\.(?:insert|update)/);
  assert.match(adminJs, /id="announcementNotify"/);
  assert.match(announcementMigration, /public\.admin_publish_announcement/);
  assert.match(announcementMigration, /public\.is_admin\(\)/);
});

test('announcement notification delivery is audience-scoped and idempotent', () => {
  assert.match(announcementMigration, /admin_announcement:'\|\|v_announcement\.id::text/);
  assert.match(announcementMigration, /on conflict \(recipient_id,source_key\) do update/i);
  assert.match(announcementMigration, /p\.role is distinct from 'admin'/);
  assert.match(announcementMigration, /v_announcement\.audience='both'/);
  assert.match(announcementMigration, /p_account_type/ === '' ? /never/ : /p\.account_type='professional'/);
  assert.match(announcementMigration, /p\.account_type='patient'/);
  assert.match(announcementMigration, /revoke all on function public\.admin_publish_announcement/);
  assert.match(announcementMigration, /grant execute on function public\.admin_publish_announcement/);
});
