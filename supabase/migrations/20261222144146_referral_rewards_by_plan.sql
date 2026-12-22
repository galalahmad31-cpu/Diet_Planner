alter table public.reward_rules
 add column if not exists qualifying_plan_id uuid references public.subscription_plans(id) on delete restrict;

create index if not exists reward_rules_referral_plan_active_idx
 on public.reward_rules(qualifying_plan_id,threshold_value)
 where rule_type='referral' and is_active=true;

create or replace function public.admin_save_reward_rule(p_rule jsonb)
returns uuid language plpgsql security definer set search_path=''
as $function$
declare
 v_id uuid;v_type text;v_threshold integer;v_discount numeric;v_days integer;v_max integer;
 v_active boolean;v_target text;v_target_ids uuid[];v_qualifying_plan_id uuid;
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 v_id:=nullif(p_rule->>'id','')::uuid;v_type:=p_rule->>'rule_type';
 v_threshold:=(p_rule->>'threshold_value')::integer;v_discount:=(p_rule->>'discount_percent')::numeric;
 v_days:=coalesce(nullif(p_rule->>'validity_days','')::integer,30);
 v_max:=nullif(p_rule->>'max_rewards_per_user','')::integer;
 v_active:=coalesce((p_rule->>'is_active')::boolean,false);
 v_target:=coalesce(nullif(p_rule->>'target_type',''),'subscription');
 v_target_ids:=coalesce(array(select distinct id::uuid from jsonb_array_elements_text(coalesce(p_rule->'target_ids','[]'::jsonb)) as ids(id)),'{}'::uuid[]);
 v_qualifying_plan_id:=nullif(p_rule->>'qualifying_plan_id','')::uuid;

 if v_type not in ('referral','loyalty') or v_threshold<=0 or v_discount<=0 or v_discount>100
  or v_days<=0 or (v_max is not null and v_max<1) or v_target not in ('subscription','book') then
  raise exception 'Invalid reward rule';
 end if;
 if v_type='referral' and v_qualifying_plan_id is not null and not exists(
  select 1 from public.subscription_plans p where p.id=v_qualifying_plan_id and p.is_active and not p.is_free_trial and p.price>0
 ) then raise exception 'Selected qualifying plan must be an active paid plan'; end if;
 if v_type='loyalty' and v_qualifying_plan_id is not null then raise exception 'Loyalty rules cannot have a qualifying referral plan'; end if;
 if cardinality(v_target_ids)>0 then
  if v_target='subscription' and exists(select 1 from unnest(v_target_ids) x(id) left join public.subscription_plans p on p.id=x.id where p.id is null or p.is_free_trial or p.price<=0) then raise exception 'Selected subscription plans must be existing paid plans';
  elsif v_target='book' and exists(select 1 from unnest(v_target_ids) x(id) left join public.books b on b.id=x.id where b.id is null or b.is_free or b.status<>'published') then raise exception 'Selected books must be published paid books'; end if;
 end if;
 if v_id is null then
  insert into public.reward_rules(rule_type,threshold_value,discount_percent,validity_days,max_rewards_per_user,is_active,target_type,target_ids,qualifying_plan_id)
  values(v_type,v_threshold,v_discount,v_days,v_max,v_active,v_target,v_target_ids,v_qualifying_plan_id) returning id into v_id;
 else
  update public.reward_rules set rule_type=v_type,threshold_value=v_threshold,discount_percent=v_discount,validity_days=v_days,max_rewards_per_user=v_max,is_active=v_active,target_type=v_target,target_ids=v_target_ids,qualifying_plan_id=v_qualifying_plan_id,updated_at=now() where id=v_id;
  if not found then raise exception 'Reward rule not found'; end if;
 end if;
 return v_id;
end;
$function$;

create or replace function public.evaluate_user_rewards(p_user_id uuid)
returns void language plpgsql security definer set search_path=''
as $function$
declare
 r record;v_referrals integer;v_paid_days integer;v_count integer;v_milestone integer;
 v_referrals_enabled boolean;v_loyalty_enabled boolean;
begin
 if p_user_id is null then return; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,9876));
 select coalesce(enabled,false) and coalesce(referrals_enabled,false)
   and (coalesce(audience_mode,'all')='all' or p_user_id=any(coalesce(allowed_referrer_ids,'{}'::uuid[]))),
  coalesce(enabled,false) and coalesce(loyalty_enabled,false)
   and (coalesce(loyalty_audience_mode,'all')='all' or p_user_id=any(coalesce(loyalty_allowed_user_ids,'{}'::uuid[])))
 into v_referrals_enabled,v_loyalty_enabled from public.reward_program_settings where id=true;
 if not coalesce(v_referrals_enabled,false) and not coalesce(v_loyalty_enabled,false) then return; end if;
 select coalesce(sum(paid_days),0)::integer into v_paid_days from public.reward_subscription_events where user_id=p_user_id;
 for r in select * from public.reward_rules where is_active=true
  and ((rule_type='referral' and v_referrals_enabled) or (rule_type='loyalty' and v_loyalty_enabled))
 loop
  if r.rule_type='referral' then
   select count(*)::integer into v_referrals
   from public.referral_attributions a
   join public.subscriptions s on s.id=a.qualified_subscription_id
   where a.referrer_user_id=p_user_id and a.status='qualified'
    and (r.qualifying_plan_id is null or s.plan_id=r.qualifying_plan_id);
   v_count:=v_referrals;
  else v_count:=v_paid_days;
  end if;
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
