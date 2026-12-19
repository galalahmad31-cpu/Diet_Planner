import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const [html, js, recipientsMigration, adminJs, atomicMigration] = await Promise.all([
 readFile(new URL('../../admin.html',import.meta.url),'utf8'),
 readFile(new URL('../../js/admin-communication.js',import.meta.url),'utf8'),
 readFile(new URL('../../supabase/migrations/20261219210000_add_selected_communication_recipients.sql',import.meta.url),'utf8'),
 readFile(new URL('../../js/admin.js',import.meta.url),'utf8'),
 readFile(new URL('../../supabase/migrations/20261219235900_unified_communication_publisher.sql',import.meta.url),'utf8')
]);
test('single composer exposes notification, announcement and combined publishing modes',()=>{
 assert.match(html,/id="communicationPublishMode"/);
 for(const mode of ['notification','announcement','both'])assert.match(html,new RegExp('value="'+mode+'"'));
 assert.match(html,/id="communicationAnnouncementAudience"/);
 assert.match(js,/admin_publish_communication/);
});
test('selected recipients remain searchable, bounded, removable and admin-excluded',()=>{
 assert.match(html,/id="communicationRecipientSearch"/);
 assert.match(js,/selectedRecipients.size>=500/);
 assert.match(js,/data-remove-recipient/);
 assert.match(js,/\.neq\("role","admin"\)/);
 assert.match(recipientsMigration,/cardinality\(p_recipient_ids\) > 500/);
});
test('unified database publishing is transactional and delegates to existing secured RPCs',()=>{
 assert.match(atomicMigration,/public\.admin_send_communication_campaign/);
 assert.match(atomicMigration,/public\.admin_publish_announcement/);
 assert.match(atomicMigration,/p_mode is null or p_mode not in/);\n assert.match(atomicMigration,/p_mode\s+in\s+\('announcement','both'\)/);
 assert.match(atomicMigration,/revoke all on function public\.admin_publish_communication/);
 assert.match(atomicMigration,/grant execute on function public\.admin_publish_communication/);
});
test('new announcement action opens the unified composer; editing remains supported',()=>{
 assert.match(adminJs,/openAnnouncementComposer/);
 assert.match(adminJs,/openAnnouncementForm\(item\)/);
});
