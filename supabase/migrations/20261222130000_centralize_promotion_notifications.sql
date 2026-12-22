-- One database-owned notification path for targeted coupons and enabled reward programs.
create or replace function private.dispatch_promotion_notifications(
 p_event_type text,
 p_source_key text,
 p_title text,
 p_body text,
 p_recipient_ids uuid[]
) returns integer
language plpgsql
security definer
set search_path=''
as $$
declare v_count integer:=0;
begin
 if p_event_type not in ('promotion_offer','referral_program_enabled','loyalty_program_enabled')
   or nullif(p_source_key,'') is null or nullif(p_title,'') is null
   or p_recipient_ids is null or cardinality(p_recipient_ids)=0 then
  return 0;
 end if;

 insert into public.notifications(recipient_id,actor_id,event_type,title,body,source_key)
 select distinct p.id, null, p_event_type, p_title, coalesce(p_body,''), p_source_key
 from public.profiles p
 where p.id=any(p_recipient_ids)
   and p.account_type='professional'
   and coalesce(p.role,'')<>'admin'
 on conflict(recipient_id,source_key) do nothing;
 get diagnostics v_count = row_count;
 return v_count;
end;
$$;
revoke all on function private.dispatch_promotion_notifications(text,text,text,text,uuid[]) from public,anon,authenticated;
grant execute on function private.dispatch_promotion_notifications(text,text,text,text,uuid[]) to postgres;

create or replace function private.notify_coupon_audience_change()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
 v_title text;
 v_code text;
 v_discount text;
 v_kind_label text;
 v_active boolean;
 v_starts timestamptz;
 v_expires timestamptz;
 v_owner uuid;
 v_ids uuid[];
begin
 if new.audience_mode='legacy_all' then return new; end if;

 if new.coupon_kind='subscription' then
  select c.title,c.code,c.discount_type,c.discount_value,c.is_active,c.starts_at,c.expires_at,c.owner_user_id
   into v_title,v_code,v_kind_label,v_discount,v_active,v_starts,v_expires,v_owner
  from public.subscription_coupons c where c.id=new.coupon_id;
 else
  select c.title,c.code,c.discount_type,c.discount_value,c.is_active,c.starts_at,c.expires_at,c.owner_user_id
   into v_title,v_code,v_kind_label,v_discount,v_active,v_starts,v_expires,v_owner
  from public.book_coupons c where c.id=new.coupon_id;
 end if;

 if not found or not coalesce(v_active,false) or v_owner is not null
   or (v_starts is not null and v_starts>now())
   or (v_expires is not null and v_expires<=now()) then
  return new;
 end if;

 if new.audience_mode='all_professionals' then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p
  where p.account_type='professional' and coalesce(p.role,'')<>'admin'
    and not (p.id=any(coalesce(new.excluded_user_ids,'{}'::uuid[])));
 else
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p
  where p.id=any(coalesce(new.included_user_ids,'{}'::uuid[]))
    and p.account_type='professional' and coalesce(p.role,'')<>'admin'
    and not (p.id=any(coalesce(new.excluded_user_ids,'{}'::uuid[])));
 end if;

 perform private.dispatch_promotion_notifications(
  'promotion_offer',
  'promotion:coupon:'||new.coupon_kind||':'||new.coupon_id::text,
  'عرض جديد متاح لك',
  'تم تخصيص كوبون '||coalesce(v_code,'')||' لك على '||
   case when new.coupon_kind='book' then 'الكتب المدفوعة' else 'باقات الاشتراك' end||
   '. افتح العروض والمكافآت لمعرفة قيمة الخصم والمنتجات المشمولة وشروط الاستخدام.',
  v_ids
 );
 return new;
end;
$$;
revoke all on function private.notify_coupon_audience_change() from public,anon,authenticated;

drop trigger if exists notify_coupon_audience_change on public.coupon_audience_rules;
create trigger notify_coupon_audience_change
after insert or update of audience_mode,included_user_ids,excluded_user_ids
on public.coupon_audience_rules
for each row execute function private.notify_coupon_audience_change();

create or replace function private.notify_enabled_reward_programs()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
 v_ids uuid[];
begin
 if coalesce(new.referrals_enabled,false) and coalesce(new.enabled,false) then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p
  where p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and (coalesce(new.audience_mode,'all')='all'
     or p.id=any(coalesce(new.allowed_referrer_ids,'{}'::uuid[])));
  perform private.dispatch_promotion_notifications(
   'referral_program_enabled','promotion:program:referrals',
   'برنامج الدعوات متاح الآن',
   'تم تفعيل برنامج الدعوات لحسابك. يمكنك مشاركة رابط الدعوة ومتابعة المكافآت من صفحة العروض والمكافآت.',
   v_ids
  );
 else
  delete from public.notifications
  where event_type='referral_program_enabled' and read_at is null
   and source_key='promotion:program:referrals';
 end if;

 if coalesce(new.loyalty_enabled,false) and coalesce(new.enabled,false) then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p
  where p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and (coalesce(new.loyalty_audience_mode,'all')='all'
     or p.id=any(coalesce(new.loyalty_allowed_user_ids,'{}'::uuid[])));
  perform private.dispatch_promotion_notifications(
   'loyalty_program_enabled','promotion:program:loyalty',
   'برنامج مكافآت النشاط متاح الآن',
   'تم تفعيل برنامج مكافآت النشاط لحسابك. تابع تقدمك والمكافآت المتاحة من صفحة العروض والمكافآت.',
   v_ids
  );
 else
  delete from public.notifications
  where event_type='loyalty_program_enabled' and read_at is null
   and source_key='promotion:program:loyalty';
 end if;
 return new;
end;
$$;
revoke all on function private.notify_enabled_reward_programs() from public,anon,authenticated;

drop trigger if exists notify_enabled_reward_programs on public.reward_program_settings;
create trigger notify_enabled_reward_programs
after insert or update of enabled,referrals_enabled,loyalty_enabled,audience_mode,allowed_referrer_ids,loyalty_audience_mode,loyalty_allowed_user_ids
on public.reward_program_settings
for each row execute function private.notify_enabled_reward_programs();
