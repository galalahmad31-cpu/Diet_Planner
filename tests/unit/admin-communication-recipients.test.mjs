import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, js, migration] = await Promise.all([
  readFile(new URL('../../admin.html', import.meta.url), 'utf8'),
  readFile(new URL('../../js/admin-communication.js', import.meta.url), 'utf8'),
  readFile(new URL('../../supabase/migrations/20261219210000_add_selected_communication_recipients.sql', import.meta.url), 'utf8')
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
