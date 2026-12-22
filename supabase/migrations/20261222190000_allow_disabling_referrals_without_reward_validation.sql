create or replace function public.admin_update_reward_program(p_settings jsonb)
returns void
language plpgsql
security definer
set search_path=''
as $function$
declare
 v_master boolean;v_referrals boolean;v_loyalty boolean;
 v_mode text;v_loyalty_mode text;v_max integer;v_rewards jsonb;
 v_allowed uuid[];v_loyalty_allowed uuid[];
begin
 if not public.is_admin() then
  raise exception 'Administrator access required' using errcode='42501';
 end if;

 v_mode:=coalesce(p_settings->>'audience_mode','all_users');
 v_loyalty_mode:=coalesce(p_settings->>'loyalty_audience_mode','all_users');
 if v_mode not in ('all','all_users','all_professionals','all_patients','active_professionals','active_patients','selected') then
  raise exception 'Invalid referral audience mode';
 end if;
 if v_loyalty_mode not in ('all','all_users','all_professionals','all_patients','active_professionals','active_patients','selected') then
  raise exception 'Invalid loyalty audience mode';
 end if;

 v_master:=coalesce((p_settings->>'enabled')::boolean,false);
 v_referrals:=coalesce((p_settings->>'referrals_enabled')::boolean,v_master);
 v_loyalty:=coalesce((p_settings->>'loyalty_enabled')::boolean,v_master);
 v_max:=nullif(p_settings->>'max_referrals_per_user','')::integer;
 v_rewards:=coalesce(p_settings->'referral_invitee_rewards','[]'::jsonb);

 v_allowed:=coalesce(array(select jsonb_array_elements_text(coalesce(p_settings->'allowed_referrer_ids','[]'::jsonb))::uuid),'{}'::uuid[]);
 v_loyalty_allowed:=coalesce(array(select jsonb_array_elements_text(coalesce(p_settings->'loyalty_allowed_user_ids','[]'::jsonb))::uuid),'{}'::uuid[]);

 if v_referrals then
  if jsonb_typeof(v_rewards)<>'array' then raise exception 'Invitee rewards must be an array'; end if;
  if v_max is not null and v_max<1 then raise exception 'Invalid referral limit'; end if;
  if exists(
   select 1 from jsonb_array_elements(v_rewards) x
   left join public.subscription_plans p on p.id=(x->>'plan_id')::uuid
   where nullif(x->>'plan_id','') is null or p.id is null or not p.is_active or p.is_free_trial or p.price<=0
    or coalesce((x->>'discount_percent')::numeric,0)<=0 or (x->>'discount_percent')::numeric>100
    or coalesce((x->>'validity_days')::integer,0) not between 1 and 3650
  ) then raise exception 'Invalid invitee reward configuration'; end if;
  if (select count(*) from jsonb_array_elements(v_rewards))<>
     (select count(distinct x->>'plan_id') from jsonb_array_elements(v_rewards) x)
  then raise exception 'Each subscription plan can have only one invitee reward'; end if;
  if v_mode='selected' and cardinality(v_allowed)=0 then
   raise exception 'Select at least one referral audience member';
  end if;
 end if;

 if v_loyalty and v_loyalty_mode='selected' and cardinality(v_loyalty_allowed)=0 then
  raise exception 'Select at least one loyalty audience member';
 end if;

 insert into public.reward_program_settings(
  id,enabled,referrals_enabled,loyalty_enabled,audience_mode,allowed_referrer_ids,
  max_referrals_per_user,loyalty_audience_mode,loyalty_allowed_user_ids,
  referral_invitee_discount_percent,referral_invitee_plan_ids,updated_by,updated_at
 )
 values(
  true,(v_referrals or v_loyalty),v_referrals,v_loyalty,v_mode,v_allowed,
  v_max,v_loyalty_mode,v_loyalty_allowed,0,'{}'::uuid[],auth.uid(),now()
 )
 on conflict(id) do update set
  enabled=excluded.enabled,referrals_enabled=excluded.referrals_enabled,
  loyalty_enabled=excluded.loyalty_enabled,audience_mode=excluded.audience_mode,
  allowed_referrer_ids=excluded.allowed_referrer_ids,
  max_referrals_per_user=excluded.max_referrals_per_user,
  loyalty_audience_mode=excluded.loyalty_audience_mode,
  loyalty_allowed_user_ids=excluded.loyalty_allowed_user_ids,
  referral_invitee_discount_percent=0,referral_invitee_plan_ids='{}'::uuid[],
  updated_by=auth.uid(),updated_at=now();

 -- Preserve invitee reward rules while referrals are disabled.
 if v_referrals then
  insert into public.referral_invitee_reward_rules(plan_id,discount_percent,validity_days,updated_at)
  select (x->>'plan_id')::uuid,(x->>'discount_percent')::numeric,(x->>'validity_days')::integer,now()
  from jsonb_array_elements(v_rewards) x
  on conflict(plan_id) do update set
   discount_percent=excluded.discount_percent,validity_days=excluded.validity_days,updated_at=now();

  delete from public.referral_invitee_reward_rules r
  where not exists(select 1 from jsonb_array_elements(v_rewards) x where (x->>'plan_id')::uuid=r.plan_id);
 end if;
end;
$function$;