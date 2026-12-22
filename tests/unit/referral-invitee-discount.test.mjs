import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql=readFileSync(new URL('../../supabase/migrations/20261222095545_referral_invitee_discount.sql',import.meta.url),'utf8').toLowerCase();

test('invitee discount is independently configured and disabled by default',()=>{
 assert.match(sql,/referral_invitee_discount_percent numeric\(5,2\) not null default 0/);
 assert.match(sql,/referral_invitee_plan_ids uuid\[\] not null default/);
 assert.match(sql,/if coalesce\(v_settings\.referral_invitee_discount_percent,0\)>0 then/);
});

test('invitee coupon is one-use, user-owned, and expires seven days after referral attribution',()=>{
 assert.match(sql,/v_expires_at:=now\(\)\+interval '7 days'/);
 assert.match(sql,/max_uses,is_active/);
 assert.match(sql,/1,true,p_user_id/);
 assert.match(sql,/owner_user_id\s*\)/);
 assert.match(sql,/referral_invitee_benefits/);
});

test('admin settings validate paid active plans and discount bounds',()=>{
 assert.match(sql,/v_invitee_discount<0 or v_invitee_discount>100/);
 assert.match(sql,/not p\.is_active or p\.is_free_trial or p\.price<=0/);
 assert.match(sql,/enable referrals before configuring an invitee discount/);
});

test('referral attribution remains unique and coupon issuance is transactional with attribution',()=>{
 assert.match(sql,/on conflict\(referred_user_id\) do nothing/);
 assert.match(sql,/returning id into v_attribution_id/);
 assert.match(sql,/if v_attribution_id is null then return false/);
 assert.ok(sql.indexOf('insert into public.referral_attributions')<sql.indexOf('insert into public.referral_invitee_benefits'));
});
