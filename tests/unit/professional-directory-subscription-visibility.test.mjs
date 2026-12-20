import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [directoryJs, adminJs, migration, listingMigration] = await Promise.all([
  readFile(new URL('../../js/professional-directory.js', import.meta.url), 'utf8'),
  readFile(new URL('../../js/admin.js', import.meta.url), 'utf8'),
  readFile(new URL('../../supabase/migrations/20261220023950_enforce_active_subscription_for_public_professional_directory.sql', import.meta.url), 'utf8'),
  readFile(new URL('../../supabase/migrations/20261220024203_isolate_public_professional_directory_listing.sql', import.meta.url), 'utf8')
]);

test('public professional directory uses RLS-filtered profile reads and active offers', () => {
  assert.match(directoryJs, /rpc\("list_public_professional_directory"/);
  assert.match(directoryJs, /p_profile_id:profileId/);
  assert.match(directoryJs, /\.eq\("is_active",true\)/);
  assert.match(migration, /create policy professional_directory_authenticated_read[\s\S]*?private\.professional_has_active_subscription\(user_id\)/);
  assert.doesNotMatch(migration, /or \(select public\.is_admin\(\)\)/);
  assert.match(migration, /s\.status = 'paid'[\s\S]*?s\.start_date <= current_date[\s\S]*?s\.expiry_date >= current_date/);
  assert.match(listingMigration, /private\.professional_has_active_subscription\(d\.user_id\)/);
  assert.match(listingMigration, /p_profile_id is null or d\.user_id=p_profile_id/);
  assert.doesNotMatch(migration, /p\.role = 'admin'/);
});

test('admin review is isolated behind an authenticated admin-checked RPC', () => {
  assert.match(adminJs, /rpc\('admin_professional_directory_review'/);
  assert.match(adminJs, /function renderProfessionalReviewPager\(\)/);
  assert.doesNotMatch(adminJs, /from\('professional_directory_profiles'\)\.select\('user_id'/);
  assert.match(migration, /if auth\.uid\(\) is null or not public\.is_admin\(\) then raise exception 'admin_required'/);
  assert.match(migration, /revoke all on function public\.admin_professional_directory_review[\s\S]*?from public,anon/);
  assert.match(migration, /grant execute on function public\.admin_professional_directory_review[\s\S]*?to authenticated/);
});
