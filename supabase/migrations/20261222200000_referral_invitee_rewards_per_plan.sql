
create table if not exists public.referral_invitee_reward_rules (
  plan_id uuid primary key references public.subscription_plans(id) on delete cascade,
  discount_percent numeric(5,2) not null check (discount_percent > 0 and discount_percent <= 100),
  validity_days integer not null check (validity_days between 1 and 3650),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.referral_invitee_reward_rules enable row level security;
drop policy if exists referral_invitee_reward_rules_admin_read on public.referral_invitee_reward_rules;
create policy referral_invitee_reward_rules_admin_read on public.referral_invitee_reward_rules
 for select to authenticated using ((select public.is_admin()));
grant select on public.referral_invitee_reward_rules to authenticated;

-- Preserve the existing single-benefit records while allowing multiple plan-specific benefits per referral.
alter table public.referral_invitee_benefits
 drop constraint if exists referral_invitee_benefits_attribution_id_key;
alter table public.referral_invitee_benefits
 drop constraint if exists referral_invitee_benefits_referred_user_id_key;
create index if not exists referral_invitee_benefits_user_issued_idx
 on public.referral_invitee_benefits(referred_user_id,issued_at desc);

-- Migrate the previous global/selected-plan setting to explicit plan rules.
insert into public.referral_invitee_reward_rules(plan_id,discount_percent,validity_days)
select p.id,s.referral_invitee_discount_percent,7
from public.reward_program_settings s
join public.subscription_plans p on p.is_active and not p.is_free_trial and p.price>0
where s.id=true and s.referral_invitee_discount_percent>0
 and (cardinality(s.referral_invitee_plan_ids)=0 or p.id=any(s.referral_invitee_plan_ids))
on conflict(plan_id) do nothing;

create or replace function public.admin_update_reward_program(p_settings jsonb)
returns void language plpgsql security definer set search_path=''
as $function$
declare
 v_master boolean;v_referrals boolean;v_loyalty boolean;v_mode text;v_loyalty_mode text;
 v_max integer;v_rewards jsonb;v_allowed uuid[];v_loyalty_allowed uuid[];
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
 v_rewards:=coalesce(p_settings->'referral_invitee_rewards','[]'::jsonb);
 if jsonb_typeof(v_rewards)<>'array' then raise exception 'Invitee rewards must be an array'; end if;
 v_allowed:=coalesce(array(select jsonb_array_elements_text(coalesce(p_settings->'allowed_referrer_ids','[]'::jsonb))::uuid),'{}'::uuid[]);
 v_loyalty_allowed:=coalesce(array(select jsonb_array_elements_text(coalesce(p_settings->'loyalty_allowed_user_ids','[]'::jsonb))::uuid),'{}'::uuid[]);
 if v_max is not null and v_max<1 then raise exception 'Invalid referral limit'; end if;
 if exists(
   select 1 from jsonb_array_elements(v_rewards) x
   left join public.subscription_plans p on p.id=(x->>'plan_id')::uuid
   where nullif(x->>'plan_id','') is null
      or p.id is null or not p.is_active or p.is_free_trial or p.price<=0
      or coalesce((x->>'discount_percent')::numeric,0)<=0
      or (x->>'discount_percent')::numeric>100
      or coalesce((x->>'validity_days')::integer,0) not between 1 and 3650
 ) then raise exception 'Invalid invitee reward configuration'; end if;
 if (select count(*) from jsonb_array_elements(v_rewards)) <>
    (select count(distinct x->>'plan_id') from jsonb_array_elements(v_rewards) x)
 then raise exception 'Each subscription plan can have only one invitee reward'; end if;
 if v_mode='selected' and cardinality(v_allowed)=0 then raise exception 'Select at least one referral audience member'; end if;
 if v_loyalty_mode='selected' and cardinality(v_loyalty_allowed)=0 then raise exception 'Select at least one loyalty audience member'; end if;

 insert into public.reward_program_settings(
  id,enabled,referrals_enabled,loyalty_enabled,audience_mode,allowed_referrer_ids,
  max_referrals_per_user,loyalty_audience_mode,loyalty_allowed_user_ids,
  referral_invitee_discount_percent,referral_invitee_plan_ids,updated_by,updated_at
 ) values(
  true,(v_referrals or v_loyalty),v_referrals,v_loyalty,v_mode,v_allowed,
  v_max,v_loyalty_mode,v_loyalty_allowed,0,'{}'::uuid[],auth.uid(),now()
 )
 on conflict(id) do update set
  enabled=excluded.enabled,referrals_enabled=excluded.referrals_enabled,loyalty_enabled=excluded.loyalty_enabled,
  audience_mode=excluded.audience_mode,allowed_referrer_ids=excluded.allowed_referrer_ids,
  max_referrals_per_user=excluded.max_referrals_per_user,loyalty_audience_mode=excluded.loyalty_audience_mode,
  loyalty_allowed_user_ids=excluded.loyalty_allowed_user_ids,
  referral_invitee_discount_percent=0,referral_invitee_plan_ids='{}'::uuid[],
  updated_by=auth.uid(),updated_at=now();

 insert into public.referral_invitee_reward_rules(plan_id,discount_percent,validity_days,updated_at)
 select (x->>'plan_id')::uuid,(x->>'discount_percent')::numeric,(x->>'validity_days')::integer,now()
 from jsonb_array_elements(v_rewards) x
 on conflict(plan_id) do update set
  discount_percent=excluded.discount_percent,validity_days=excluded.validity_days,updated_at=now();
 delete from public.referral_invitee_reward_rules r
 where not exists(select 1 from jsonb_array_elements(v_rewards) x where (x->>'plan_id')::uuid=r.plan_id);
end;
$function$;

create or replace function public.attribute_referral(p_user_id uuid,p_code text,p_created_at timestamptz)
returns boolean language plpgsql security definer set search_path=''
as $function$
declare
 v_code text:=upper(btrim(coalesce(p_code,'')));v_ref public.referral_codes%rowtype;
 v_settings public.reward_program_settings%rowtype;v_count integer;v_attribution_id uuid;
 v_rule record;v_coupon_id uuid;v_coupon_code text;v_expires_at timestamptz;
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

 for v_rule in
  select r.plan_id,r.discount_percent,r.validity_days,p.name
  from public.referral_invitee_reward_rules r
  join public.subscription_plans p on p.id=r.plan_id
  where p.is_active and not p.is_free_trial and p.price>0
  order by p.price,p.name
 loop
  v_expires_at:=now()+make_interval(days=>v_rule.validity_days);
  v_coupon_code:='IN'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
  insert into public.subscription_coupons(
   code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,
   created_by,applies_to_all,owner_user_id
  ) values(
   v_coupon_code,'خصم المدعو - '||v_rule.name,'percent',v_rule.discount_percent,
   now(),v_expires_at,1,true,p_user_id,false,p_user_id
  ) returning id into v_coupon_id;
  insert into public.subscription_coupon_plans(coupon_id,plan_id) values(v_coupon_id,v_rule.plan_id);
  insert into public.referral_invitee_benefits(
   attribution_id,referred_user_id,coupon_id,discount_percent,issued_at,expires_at
  ) values(v_attribution_id,p_user_id,v_coupon_id,v_rule.discount_percent,now(),v_expires_at);
 end loop;
 return true;
end;
$function$;

create or replace function public.get_my_referral_invitee_benefits()
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_user uuid:=auth.uid();v_result jsonb;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'code',c.code,'discount_percent',b.discount_percent,'expires_at',b.expires_at,
  'issued_at',b.issued_at,'starts_at',c.starts_at,'coupon_id',c.id,
  'target_type','subscription','applies_to_all',c.applies_to_all,
  'target_items',case when c.applies_to_all then '[]'::jsonb else coalesce((
   select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name)
   from public.subscription_coupon_plans cp join public.subscription_plans p on p.id=cp.plan_id
   where cp.coupon_id=c.id
  ),'[]'::jsonb) end
 ) order by b.issued_at desc),'[]'::jsonb) into v_result
 from public.referral_invitee_benefits b join public.subscription_coupons c on c.id=b.coupon_id
 where b.referred_user_id=v_user and b.redeemed_at is null and b.expires_at>now()
  and c.is_active=true and (c.expires_at is null or c.expires_at>now());
 return v_result;
end;
$function$;
revoke all on function public.get_my_referral_invitee_benefits() from public,anon;
grant execute on function public.get_my_referral_invitee_benefits() to authenticated;

create or replace function public.get_my_referral_invitee_coupon(p_plan_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_user uuid:=auth.uid();v_result jsonb;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if p_plan_id is null then return null; end if;
 select jsonb_build_object(
  'code',c.code,'discount_percent',b.discount_percent,'expires_at',b.expires_at,
  'issued_at',b.issued_at,'coupon_id',c.id
 ) into v_result
 from public.referral_invitee_benefits b
 join public.subscription_coupons c on c.id=b.coupon_id
 where b.referred_user_id=v_user and b.redeemed_at is null and b.expires_at>now()
  and c.is_active=true and (c.expires_at is null or c.expires_at>now())
  and (c.applies_to_all or exists(
   select 1 from public.subscription_coupon_plans cp where cp.coupon_id=c.id and cp.plan_id=p_plan_id
  ))
 order by b.issued_at desc limit 1;
 return v_result;
end;
$function$;
revoke all on function public.get_my_referral_invitee_coupon(uuid) from public,anon;
grant execute on function public.get_my_referral_invitee_coupon(uuid) to authenticated;
