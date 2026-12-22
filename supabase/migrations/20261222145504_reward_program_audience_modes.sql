
create or replace function private.reward_audience_allows(
 p_user_id uuid,p_mode text,p_selected_ids uuid[] default '{}'::uuid[]
) returns boolean
language sql stable security definer set search_path=''
as $function$
 select exists(
  select 1 from public.profiles p
  where p.id=p_user_id
   and coalesce(p.role,'')<>'admin'
   and case coalesce(p_mode,'all_users')
    when 'all' then true
    when 'all_users' then true
    when 'all_professionals' then p.account_type='professional'
    when 'all_patients' then p.account_type='patient'
    when 'active_professionals' then p.account_type='professional' and exists(
      select 1 from public.subscriptions s where s.user_id=p.id and s.status='paid'
       and s.is_free_trial=false and s.start_date<=current_date and s.expiry_date>=current_date
    )
    when 'active_patients' then p.account_type='patient' and exists(
      select 1 from public.subscriptions s where s.user_id=p.id and s.status='paid'
       and s.is_free_trial=false and s.start_date<=current_date and s.expiry_date>=current_date
    )
    when 'selected' then p.id=any(coalesce(p_selected_ids,'{}'::uuid[]))
    else false
   end
 );
$function$;
revoke all on function private.reward_audience_allows(uuid,text,uuid[]) from public,anon,authenticated;

create or replace function public.admin_update_reward_program(p_settings jsonb)
returns void language plpgsql security definer set search_path=''
as $function$
declare
 v_master boolean;v_referrals boolean;v_loyalty boolean;v_mode text;v_loyalty_mode text;
 v_max integer;v_invitee_discount numeric(5,2);v_invitee_plans uuid[];
begin
 if not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 v_mode:=coalesce(p_settings->>'audience_mode','all_users');
 v_loyalty_mode:=coalesce(p_settings->>'loyalty_audience_mode','all_users');
 if v_mode not in ('all','all_users','all_professionals','all_patients','active_professionals','active_patients','selected')
 then raise exception 'Invalid referral audience mode'; end if;
 if v_loyalty_mode not in ('all','all_users','all_professionals','all_patients','active_professionals','active_patients','selected')
 then raise exception 'Invalid loyalty audience mode'; end if;
 v_master:=coalesce((p_settings->>'enabled')::boolean,false);
 v_referrals:=coalesce((p_settings->>'referrals_enabled')::boolean,v_master);
 v_loyalty:=coalesce((p_settings->>'loyalty_enabled')::boolean,v_master);
 v_max:=nullif(p_settings->>'max_referrals_per_user','')::integer;
 v_invitee_discount:=coalesce(nullif(p_settings->>'referral_invitee_discount_percent','')::numeric,0);
 v_invitee_plans:=coalesce(array(select distinct jsonb_array_elements_text(coalesce(p_settings->'referral_invitee_plan_ids','[]'::jsonb))::uuid),'{}'::uuid[]);
 if v_max is not null and v_max<1 then raise exception 'Invalid referral limit'; end if;
 if v_invitee_discount<0 or v_invitee_discount>100 then raise exception 'Invalid invitee discount'; end if;
 if cardinality(v_invitee_plans)>0 and exists(
  select 1 from unnest(v_invitee_plans) x(id) left join public.subscription_plans p on p.id=x.id
  where p.id is null or not p.is_active or p.is_free_trial or p.price<=0
 ) then raise exception 'Invalid invitee subscription plan'; end if;
 if v_invitee_discount>0 and not v_referrals then raise exception 'Enable referrals before configuring an invitee discount'; end if;
 if v_mode='selected' and cardinality(coalesce(array(select jsonb_array_elements_text(coalesce(p_settings->'allowed_referrer_ids','[]'::jsonb))::uuid),'{}'::uuid[]))=0
 then raise exception 'Select at least one referral audience member'; end if;
 if v_loyalty_mode='selected' and cardinality(coalesce(array(select jsonb_array_elements_text(coalesce(p_settings->'loyalty_allowed_user_ids','[]'::jsonb))::uuid),'{}'::uuid[]))=0
 then raise exception 'Select at least one loyalty audience member'; end if;
 insert into public.reward_program_settings(id,enabled,referrals_enabled,loyalty_enabled,audience_mode,
  allowed_referrer_ids,max_referrals_per_user,loyalty_audience_mode,loyalty_allowed_user_ids,
  referral_invitee_discount_percent,referral_invitee_plan_ids,updated_by,updated_at)
 values(true,(v_referrals or v_loyalty),v_referrals,v_loyalty,v_mode,
  coalesce(array(select jsonb_array_elements_text(coalesce(p_settings->'allowed_referrer_ids','[]'::jsonb))::uuid),'{}'),
  v_max,v_loyalty_mode,
  coalesce(array(select jsonb_array_elements_text(coalesce(p_settings->'loyalty_allowed_user_ids','[]'::jsonb))::uuid),'{}'),
  v_invitee_discount,v_invitee_plans,auth.uid(),now())
 on conflict(id) do update set enabled=excluded.enabled,referrals_enabled=excluded.referrals_enabled,
  loyalty_enabled=excluded.loyalty_enabled,audience_mode=excluded.audience_mode,
  allowed_referrer_ids=excluded.allowed_referrer_ids,max_referrals_per_user=excluded.max_referrals_per_user,
  loyalty_audience_mode=excluded.loyalty_audience_mode,loyalty_allowed_user_ids=excluded.loyalty_allowed_user_ids,
  referral_invitee_discount_percent=excluded.referral_invitee_discount_percent,
  referral_invitee_plan_ids=excluded.referral_invitee_plan_ids,updated_by=auth.uid(),updated_at=now();
end;
$function$;

create or replace function public.evaluate_user_rewards(p_user_id uuid)
returns void language plpgsql security definer set search_path=''
as $function$
declare
 r record;v_referrals integer;v_paid_days integer;v_count integer;v_milestone integer;
 v_referrals_enabled boolean:=false;v_loyalty_enabled boolean:=false;
begin
 if p_user_id is null then return; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,9876));
 select coalesce(enabled,false) and coalesce(referrals_enabled,false)
   and private.reward_audience_allows(p_user_id,audience_mode,allowed_referrer_ids),
  coalesce(enabled,false) and coalesce(loyalty_enabled,false)
   and private.reward_audience_allows(p_user_id,loyalty_audience_mode,loyalty_allowed_user_ids)
 into v_referrals_enabled,v_loyalty_enabled
 from public.reward_program_settings where id=true;
 if not coalesce(v_referrals_enabled,false) and not coalesce(v_loyalty_enabled,false) then return; end if;
 select coalesce(sum(paid_days),0)::integer into v_paid_days
 from public.reward_subscription_events where user_id=p_user_id;
 for r in select * from public.reward_rules where is_active=true
  and ((rule_type='referral' and v_referrals_enabled) or (rule_type='loyalty' and v_loyalty_enabled))
 loop
  if r.rule_type='referral' then
   select count(*)::integer into v_referrals
   from public.referral_attributions a join public.subscriptions s on s.id=a.qualified_subscription_id
   where a.referrer_user_id=p_user_id and a.status='qualified'
    and (r.qualifying_plan_id is null or s.plan_id=r.qualifying_plan_id);
   v_count:=v_referrals;
  else v_count:=v_paid_days; end if;
  v_milestone:=floor(v_count/r.threshold_value)::integer;
  if r.max_rewards_per_user is not null then v_milestone:=least(v_milestone,r.max_rewards_per_user); end if;
  if v_milestone>0 then
   perform public.issue_reward_coupon(p_user_id,r.rule_type,
    r.rule_type||':'||p_user_id::text||':'||r.id::text||':'||g::text,
    r.discount_percent,r.validity_days,r.target_type,r.target_ids)
   from generate_series(1,v_milestone) g;
  end if;
 end loop;
end;
$function$;

create or replace function public.attribute_referral(p_user_id uuid,p_code text,p_created_at timestamptz)
returns boolean language plpgsql security definer set search_path=''
as $function$
declare
 v_code text:=upper(btrim(coalesce(p_code,'')));
 v_ref public.referral_codes%rowtype;v_settings public.reward_program_settings%rowtype;
 v_count integer;v_attribution_id uuid;v_coupon_id uuid;v_coupon_code text;v_expires_at timestamptz;
begin
 if p_user_id is null or p_created_at is null or p_created_at<now()-interval '15 minutes'
  or v_code !~ '^[A-Z0-9_-]{4,32}$' then return false; end if;
 if exists(select 1 from public.referral_attributions where referred_user_id=p_user_id)
  or exists(select 1 from public.reward_subscription_events where user_id=p_user_id) then return false; end if;
 select * into v_settings from public.reward_program_settings where id=true;
 if not coalesce(v_settings.enabled,false) or not coalesce(v_settings.referrals_enabled,false) then return false; end if;
 select * into v_ref from public.referral_codes
 where code=v_code and code_type='user' and is_active=true and (expires_at is null or expires_at>now()) for update;
 if not found then return false; end if;
 if v_ref.owner_user_id is not null and not private.reward_audience_allows(v_ref.owner_user_id,v_settings.audience_mode,v_settings.allowed_referrer_ids) then return false; end if;
 if v_ref.max_referrals is not null then
  select count(*)::integer into v_count from public.referral_attributions where referral_code=v_code;
  if v_count>=v_ref.max_referrals then return false; end if;
 end if;
 if v_ref.owner_user_id=p_user_id then return false; end if;
 if v_ref.owner_user_id is not null then
  perform pg_advisory_xact_lock(hashtextextended(v_ref.owner_user_id::text,12345));
  if v_settings.max_referrals_per_user is not null then
   select count(*)::integer into v_count from public.referral_attributions where referrer_user_id=v_ref.owner_user_id;
   if v_count>=v_settings.max_referrals_per_user then return false; end if;
  end if;
 end if;
 insert into public.referral_attributions(referrer_user_id,referred_user_id,referral_code)
 values(v_ref.owner_user_id,p_user_id,v_ref.code)
 on conflict(referred_user_id) do nothing returning id into v_attribution_id;
 if v_attribution_id is null then return false; end if;
 if coalesce(v_settings.referral_invitee_discount_percent,0)>0 then
  v_expires_at:=now()+interval '7 days';
  v_coupon_code:='IN'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
  insert into public.subscription_coupons(code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,
   created_by,applies_to_all,owner_user_id)
  values(v_coupon_code,'خصم المدعو الجديد','percent',v_settings.referral_invitee_discount_percent,
   now(),v_expires_at,1,true,p_user_id,
   cardinality(coalesce(v_settings.referral_invitee_plan_ids,'{}'::uuid[]))=0,p_user_id)
  returning id into v_coupon_id;
  if cardinality(coalesce(v_settings.referral_invitee_plan_ids,'{}'::uuid[]))>0 then
   insert into public.subscription_coupon_plans(coupon_id,plan_id)
   select v_coupon_id,x.plan_id from unnest(v_settings.referral_invitee_plan_ids) as x(plan_id);
  end if;
  insert into public.referral_invitee_benefits(attribution_id,referred_user_id,coupon_id,discount_percent,issued_at,expires_at)
  values(v_attribution_id,p_user_id,v_coupon_id,v_settings.referral_invitee_discount_percent,now(),v_expires_at);
 end if;
 return true;
end;
$function$;

create or replace function private.notify_enabled_reward_programs()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_ids uuid[];v_referrals_was_active boolean:=false;v_loyalty_was_active boolean:=false;
begin
 if tg_op='UPDATE' then
  v_referrals_was_active:=coalesce(old.referrals_enabled,false) and coalesce(old.enabled,false);
  v_loyalty_was_active:=coalesce(old.loyalty_enabled,false) and coalesce(old.enabled,false);
 end if;
 if coalesce(new.referrals_enabled,false) and coalesce(new.enabled,false) and not v_referrals_was_active then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids from public.profiles p
  where private.reward_audience_allows(p.id,new.audience_mode,new.allowed_referrer_ids);
  perform private.dispatch_promotion_notifications('referral_program_enabled',
   'promotion:program:referrals:'||pg_catalog.gen_random_uuid()::text,
   'برنامج الدعوات متاح الآن','تم تفعيل برنامج الدعوات لحسابك. يمكنك مشاركة رابط الدعوة ومتابعة المكافآت من صفحة العروض والمكافآت.',v_ids);
 elsif not (coalesce(new.referrals_enabled,false) and coalesce(new.enabled,false)) then
  delete from public.notifications where event_type='referral_program_enabled' and read_at is null
   and (source_key='promotion:program:referrals' or source_key like 'promotion:program:referrals:%');
 end if;
 if coalesce(new.loyalty_enabled,false) and coalesce(new.enabled,false) and not v_loyalty_was_active then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids from public.profiles p
  where private.reward_audience_allows(p.id,new.loyalty_audience_mode,new.loyalty_allowed_user_ids);
  perform private.dispatch_promotion_notifications('loyalty_program_enabled',
   'promotion:program:loyalty:'||pg_catalog.gen_random_uuid()::text,
   'برنامج مكافآت النشاط متاح الآن','تم تفعيل برنامج مكافآت النشاط لحسابك. تابع تقدمك والمكافآت المتاحة من صفحة العروض والمكافآت.',v_ids);
 elsif not (coalesce(new.loyalty_enabled,false) and coalesce(new.enabled,false)) then
  delete from public.notifications where event_type='loyalty_program_enabled' and read_at is null
   and (source_key='promotion:program:loyalty' or source_key like 'promotion:program:loyalty:%');
 end if;
 return new;
end;
$$;
