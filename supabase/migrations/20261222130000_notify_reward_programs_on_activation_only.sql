-- Notify only on a real disabled -> enabled transition.
-- Each activation receives a fresh idempotency key; edits while enabled do not resend.
create or replace function private.notify_enabled_reward_programs()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
 v_ids uuid[];
 v_referrals_was_active boolean := false;
 v_loyalty_was_active boolean := false;
begin
 if tg_op = 'UPDATE' then
  v_referrals_was_active := coalesce(old.referrals_enabled,false) and coalesce(old.enabled,false);
  v_loyalty_was_active := coalesce(old.loyalty_enabled,false) and coalesce(old.enabled,false);
 end if;

 if coalesce(new.referrals_enabled,false) and coalesce(new.enabled,false)
    and not v_referrals_was_active then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p
  where p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and (coalesce(new.audience_mode,'all')='all'
     or p.id=any(coalesce(new.allowed_referrer_ids,'{}'::uuid[])));

  perform private.dispatch_promotion_notifications(
   'referral_program_enabled',
   'promotion:program:referrals:'||pg_catalog.gen_random_uuid()::text,
   'برنامج الدعوات متاح الآن',
   'تم تفعيل برنامج الدعوات لحسابك. يمكنك مشاركة رابط الدعوة ومتابعة المكافآت من صفحة العروض والمكافآت.',
   v_ids
  );
 elsif not (coalesce(new.referrals_enabled,false) and coalesce(new.enabled,false)) then
  delete from public.notifications
  where event_type='referral_program_enabled'
   and read_at is null
   and (source_key='promotion:program:referrals'
     or source_key like 'promotion:program:referrals:%');
 end if;

 if coalesce(new.loyalty_enabled,false) and coalesce(new.enabled,false)
    and not v_loyalty_was_active then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p
  where p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and (coalesce(new.loyalty_audience_mode,'all')='all'
     or p.id=any(coalesce(new.loyalty_allowed_user_ids,'{}'::uuid[])));

  perform private.dispatch_promotion_notifications(
   'loyalty_program_enabled',
   'promotion:program:loyalty:'||pg_catalog.gen_random_uuid()::text,
   'برنامج مكافآت النشاط متاح الآن',
   'تم تفعيل برنامج مكافآت النشاط لحسابك. تابع تقدمك والمكافآت المتاحة من صفحة العروض والمكافآت.',
   v_ids
  );
 elsif not (coalesce(new.loyalty_enabled,false) and coalesce(new.enabled,false)) then
  delete from public.notifications
  where event_type='loyalty_program_enabled'
   and read_at is null
   and (source_key='promotion:program:loyalty'
     or source_key like 'promotion:program:loyalty:%');
 end if;

 return new;
end;
$$;
