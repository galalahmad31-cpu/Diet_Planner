import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const communication = readFileSync(new URL('../../js/admin-communication.js', import.meta.url), 'utf8');
const adminHtml = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../../supabase/migrations/20261220040500_add_audited_communication_campaign_edit_delete.sql', import.meta.url), 'utf8');

test('sent communication history exposes edit and delete actions without creating a second history view', () => {
  assert.match(communication, /data-communication-edit/);
  assert.match(communication, /data-communication-delete/);
  assert.match(communication, /admin_update_communication_campaign/);
  assert.match(communication, /admin_delete_communication_campaign/);
  assert.equal((adminHtml.match(/id="communicationHistory"/g) || []).length, 1);
  assert.equal((adminHtml.match(/id="communicationEditDialog"/g) || []).length, 1);
});

test('editing synchronizes current notifications and preserves recipient read state', () => {
  assert.match(migration, /update public\.notifications[\s\S]*?set title=btrim\(p_title\),body=btrim\(p_body\)/i);
  assert.match(migration, /source_key='admin_campaign:'/);
  assert.doesNotMatch(migration, /set[\s\S]{0,200}read_at\s*=/i);
  assert.match(migration, /updated_at=now\(\)/);
});

test('coupon identity is immutable during campaign edits and changes are audited', () => {
  assert.match(migration, /coupon_code_snapshot is not null[\s\S]*?position\('كود الخصم: '/);
  assert.match(migration, /admin_communication_campaign_audit/);
  assert.match(migration, /values\(p_campaign_id,'updated',auth\.uid\(\)/);
});

test('deleting a campaign removes its linked notifications and preserves an audit snapshot', () => {
  assert.match(migration, /delete from public\.notifications[\s\S]*?source_key='admin_campaign:'/i);
  assert.match(migration, /values\(p_campaign_id,'deleted',auth\.uid\(\),v_before,v_count\)/);
  assert.match(migration, /delete from public\.admin_communication_campaigns where id=p_campaign_id/);
  assert.match(migration, /grant execute on function public\.admin_delete_communication_campaign/);
});

test('edit and delete endpoints are protected by admin authorization', () => {
  assert.equal((migration.match(/not public\.is_admin\(\)/g) || []).length, 2);
  assert.match(migration, /security definer[\s\S]*?set search_path = public, pg_temp/);
});
