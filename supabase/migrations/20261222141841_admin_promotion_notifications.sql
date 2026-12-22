-- Deliver promotion notifications to administrator accounts without changing specialist eligibility.
-- Administrators receive an operational copy; coupon/reward eligibility remains unchanged.

create or replace function private.dispatch_promotion_notifications(
 p_event_type text,p_source_key text,p_title text,p_body text,p_recipient_ids uuid[]
) returns integer
language plpgsql security definer set search_path=''
as $$
declare v_count integer:=0;
begin
 if p_event_type not in ('promotion_offer','referral_program_enabled','loyalty_program_enabled')
   or nullif(p_source_key,'') is null or nullif(p_title,'') is null
   or p_recipient_ids is null or cardinality(p_recipient_ids)=0 then return 0; end if;

 insert into public.notifications(recipient_id,actor_id,event_type,title,body,source_key)
 select distinct p.id, null::uuid, p_event_type, p_title, coalesce(p_body,''), p_source_key
 from public.profiles p
 where p.id=any(p_recipient_ids)
   and p.account_type='professional'
 on conflict(recipient_id,source_key) do nothing;

 get diagnostics v_count = row_count;
 return v_count;
end;
$$;
revoke all on function private.dispatch_promotion_notifications(text,text,text,text,uuid[]) from public,anon,authenticated;
grant execute on function private.dispatch_promotion_notifications(text,text,text,text,uuid[]) to postgres;

create or replace function private.dispatch_coupon_offer(
 p_coupon_kind text,p_coupon_id uuid,p_revision text
) returns integer
language plpgsql security definer set search_path=''
as $$
declare
 v_code text; v_active boolean; v_starts timestamptz; v_expires timestamptz;
 v_owner uuid; v_max_uses integer; v_used integer:=0;
 v_rule public.coupon_audience_rules%rowtype; v_ids uuid[]; v_admin_ids uuid[]; v_base_key text;
begin
 if p_coupon_kind not in ('book','subscription') or p_coupon_id is null
   or nullif(p_revision,'') is null then return 0; end if;
 v_base_key:='promotion:coupon:'||p_coupon_kind||':'||p_coupon_id::text;

 if p_coupon_kind='book' then
  select c.code,c.is_active,c.starts_at,c.expires_at,c.owner_user_id,c.max_uses
   into v_code,v_active,v_starts,v_expires,v_owner,v_max_uses
  from public.book_coupons c where c.id=p_coupon_id;
  if not found then return 0; end if;
  select count(*)::integer into v_used from public.book_coupon_uses u where u.coupon_id=p_coupon_id and u.submitted_at is not null;
 else
  select c.code,c.is_active,c.starts_at,c.expires_at,c.owner_user_id,c.max_uses
   into v_code,v_active,v_starts,v_expires,v_owner,v_max_uses
  from public.subscription_coupons c where c.id=p_coupon_id;
  if not found then return 0; end if;
  select count(*)::integer into v_used from public.subscription_coupon_uses u join public.subscriptions s on s.id=u.subscription_id where u.coupon_id=p_coupon_id and s.status in ('pending','paid');
 end if;

 if not coalesce(v_active,false) or v_owner is not null or (v_starts is not null and v_starts>now()) or (v_expires is not null and v_expires<=now()) or (v_max_uses is not null and v_used>=v_max_uses) then
  delete from public.notifications n where n.event_type='promotion_offer' and n.read_at is null and (n.source_key=v_base_key or n.source_key like v_base_key||':%');
  return 0;
 end if;

 select * into v_rule from public.coupon_audience_rules where coupon_kind=p_coupon_kind and coupon_id=p_coupon_id;
 if not found then return 0; end if;

 if v_rule.audience_mode in ('all_professionals','legacy_all') then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p where p.account_type='professional'
   and coalesce(p.role,'')<>'admin'
   and not (p.id=any(coalesce(v_rule.excluded_user_ids,'{}'::uuid[])));
 else
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p where p.id=any(coalesce(v_rule.included_user_ids,'{}'::uuid[]))
   and p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and not (p.id=any(coalesce(v_rule.excluded_user_ids,'{}'::uuid[])));
 end if;

 -- Admin copies are independent of coupon audience and exclusions.
 select coalesce(array_agg(p.id),'{}'::uuid[]) into v_admin_ids
 from public.profiles p where p.account_type='professional' and p.role='admin';
 v_ids:=array(select distinct x from unnest(coalesce(v_ids,'{}'::uuid[])||coalesce(v_admin_ids,'{}'::uuid[])) x);

 delete from public.notifications n where n.event_type='promotion_offer' and n.read_at is null
  and (n.source_key=v_base_key or n.source_key like v_base_key||':%')
  and not (n.recipient_id=any(v_ids));

 return private.dispatch_promotion_notifications(
  'promotion_offer',v_base_key||':'||p_revision,'عرض جديد متاح لك',
  'تم تخصيص كوبون '||coalesce(v_code,'')||' لك على '||
   case when p_coupon_kind='book' then 'الكتب المدفوعة' else 'باقات الاشتراك' end||
   '. افتح العروض والمكافآت لمعرفة قيمة الخصم والمنتجات المشمولة وشروط الاستخدام.',
  v_ids
 );
end;
$$;
revoke all on function private.dispatch_coupon_offer(text,uuid,text) from public,anon,authenticated;
grant execute on function private.dispatch_coupon_offer(text,uuid,text) to postgres;

create or replace function private.notify_enabled_reward_programs()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
 v_ids uuid[];
 v_admin_ids uuid[];
 v_referrals_was_active boolean:=false;
 v_loyalty_was_active boolean:=false;
begin
 if tg_op='UPDATE' then
  v_referrals_was_active:=coalesce(old.referrals_enabled,false) and coalesce(old.enabled,false);
  v_loyalty_was_active:=coalesce(old.loyalty_enabled,false) and coalesce(old.enabled,false);
 end if;

 select coalesce(array_agg(p.id),'{}'::uuid[]) into v_admin_ids
 from public.profiles p where p.account_type='professional' and p.role='admin';

 if coalesce(new.referrals_enabled,false) and coalesce(new.enabled,false)
    and not v_referrals_was_active then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p
  where p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and (coalesce(new.audience_mode,'all')='all'
     or p.id=any(coalesce(new.allowed_referrer_ids,'{}'::uuid[])));
  v_ids:=array(select distinct x from unnest(coalesce(v_ids,'{}'::uuid[])||coalesce(v_admin_ids,'{}'::uuid[])) x);
  perform private.dispatch_promotion_notifications(
   'referral_program_enabled','promotion:program:referrals:'||pg_catalog.gen_random_uuid()::text,
   'برنامج الدعوات متاح الآن',
   'تم تفعيل برنامج الدعوات لحسابك. يمكنك مشاركة رابط الدعوة ومتابعة المكافآت من صفحة العروض والمكافآت.',
   v_ids
  );
 elsif not (coalesce(new.referrals_enabled,false) and coalesce(new.enabled,false)) then
  delete from public.notifications
  where event_type='referral_program_enabled' and read_at is null
   and (source_key='promotion:program:referrals' or source_key like 'promotion:program:referrals:%');
 end if;

 if coalesce(new.loyalty_enabled,false) and coalesce(new.enabled,false)
    and not v_loyalty_was_active then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p
  where p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and (coalesce(new.loyalty_audience_mode,'all')='all'
     or p.id=any(coalesce(new.loyalty_allowed_user_ids,'{}'::uuid[])));
  v_ids:=array(select distinct x from unnest(coalesce(v_ids,'{}'::uuid[])||coalesce(v_admin_ids,'{}'::uuid[])) x);
  perform private.dispatch_promotion_notifications(
   'loyalty_program_enabled','promotion:program:loyalty:'||pg_catalog.gen_random_uuid()::text,
   'برنامج مكافآت النشاط متاح الآن',
   'تم تفعيل برنامج مكافآت النشاط لحسابك. تابع تقدمك والمكافآت المتاحة من صفحة العروض والمكافآت.',
   v_ids
  );
 elsif not (coalesce(new.loyalty_enabled,false) and coalesce(new.enabled,false)) then
  delete from public.notifications
  where event_type='loyalty_program_enabled' and read_at is null
   and (source_key='promotion:program:loyalty' or source_key like 'promotion:program:loyalty:%');
 end if;
 return new;
end;
$$;
revoke all on function private.notify_enabled_reward_programs() from public,anon,authenticated;

