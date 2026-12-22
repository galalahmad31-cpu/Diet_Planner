create or replace function public.get_my_rewards_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
 v_user uuid := auth.uid();
 v_settings public.reward_program_settings%rowtype;
 v_code text;
 v_referrals integer := 0;
 v_pending integer := 0;
 v_paid_days integer := 0;
 v_rewards jsonb := '[]'::jsonb;
 v_rules jsonb := '[]'::jsonb;
 v_ref_on boolean := false;
 v_loyalty_on boolean := false;
 v_referral_eligible boolean := false;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 select * into v_settings from public.reward_program_settings where id = true;
 v_ref_on := coalesce(v_settings.enabled,false) and coalesce(v_settings.referrals_enabled,false);
 v_loyalty_on := coalesce(v_settings.enabled,false) and coalesce(v_settings.loyalty_enabled,false)
  and (coalesce(v_settings.loyalty_audience_mode,'all')='all'
   or v_user=any(coalesce(v_settings.loyalty_allowed_user_ids,'{}'::uuid[])));
 v_referral_eligible := v_ref_on and (
  coalesce(v_settings.audience_mode,'all')='all'
  or (coalesce(v_settings.audience_mode,'all')='selected'
   and v_user=any(coalesce(v_settings.allowed_referrer_ids,'{}'::uuid[]))));
 if not v_referral_eligible and not v_loyalty_on then
  return jsonb_build_object('enabled',false,'referrals_enabled',false,'loyalty_enabled',false,
   'referral_code',null,'qualified_referrals',0,'pending_referrals',0,'paid_days',0,
   'rewards','[]'::jsonb,'rules','[]'::jsonb);
 end if;
 update public.reward_ledger set status='expired'
 where user_id=v_user and status='issued' and expires_at is not null and expires_at<=now();
 if v_referral_eligible then
  v_code := 'U'||upper(substr(replace(v_user::text,'-',''),1,20));
  insert into public.referral_codes(code,owner_user_id,code_type,title)
  values(v_code,v_user,'user','كود الدعوة الشخصي')
  on conflict(owner_user_id) where code_type='user' do nothing;
  select code into v_code from public.referral_codes
  where owner_user_id=v_user and code_type='user' and is_active=true;
  select count(*) filter(where status='qualified')::integer,
   count(*) filter(where status='pending')::integer
  into v_referrals,v_pending from public.referral_attributions where referrer_user_id=v_user;
 end if;
 if v_loyalty_on then
  select coalesce(sum(paid_days),0)::integer into v_paid_days
  from public.reward_subscription_events where user_id=v_user;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',l.id,'source_type',l.source_type,'status',l.status,'earned_at',l.earned_at,
  'expires_at',l.expires_at,'coupon_code',coalesce(sc.code,bc.code),
  'discount_value',coalesce(sc.discount_value,bc.discount_value),
  'target_type',case when l.book_coupon_id is not null then 'book' else 'subscription' end,
  'target_applies_to_all',case when l.book_coupon_id is not null then bc.applies_to_all else sc.applies_to_all end,
  'target_items',case when l.book_coupon_id is not null then
   coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.title) order by b.title)
    from public.book_coupon_books cb join public.books b on b.id=cb.book_id
    where cb.coupon_id=l.book_coupon_id),'[]'::jsonb)
   else coalesce((select jsonb_agg(jsonb_build_object('id',sp.id,'name',sp.name) order by sp.name)
    from public.subscription_coupon_plans cp join public.subscription_plans sp on sp.id=cp.plan_id
    where cp.coupon_id=l.coupon_id),'[]'::jsonb) end,
  'coupon_is_active',case when l.book_coupon_id is not null then bc.is_active else sc.is_active end,
  'coupon_starts_at',case when l.book_coupon_id is not null then bc.starts_at else sc.starts_at end
 ) order by l.earned_at desc),'[]'::jsonb) into v_rewards
 from public.reward_ledger l
 left join public.subscription_coupons sc on sc.id=l.coupon_id
 left join public.book_coupons bc on bc.id=l.book_coupon_id
 where l.user_id=v_user and (
  (l.source_type='referral' and v_referral_eligible) or
  (l.source_type='loyalty' and v_loyalty_on)
 );
 select coalesce(jsonb_agg(jsonb_build_object('rule_type',rule_type,
  'threshold_value',threshold_value,'discount_percent',discount_percent,
  'max_rewards_per_user',max_rewards_per_user,'target_type',target_type)
  order by rule_type,threshold_value),'[]'::jsonb) into v_rules
 from public.reward_rules where is_active=true and (
  (rule_type='referral' and v_referral_eligible) or (rule_type='loyalty' and v_loyalty_on)
 );
 return jsonb_build_object('enabled',v_referral_eligible or v_loyalty_on,
  'referrals_enabled',v_referral_eligible,'loyalty_enabled',v_loyalty_on,
  'referral_code',v_code,'qualified_referrals',coalesce(v_referrals,0),
  'pending_referrals',coalesce(v_pending,0),'paid_days',coalesce(v_paid_days,0),
  'rewards',v_rewards,'rules',v_rules);
end;
$function$;