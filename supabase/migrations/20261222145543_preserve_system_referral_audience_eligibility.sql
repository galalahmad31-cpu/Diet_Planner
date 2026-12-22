create or replace function public.attribute_referral(p_user_id uuid,p_code text,p_created_at timestamptz)
returns boolean language plpgsql security definer set search_path=''
as $function$
declare v_code text:=upper(btrim(coalesce(p_code,'')));v_ref public.referral_codes%rowtype;v_settings public.reward_program_settings%rowtype;v_count integer;v_attribution_id uuid;v_coupon_id uuid;v_coupon_code text;v_expires_at timestamptz;
begin
 if p_user_id is null or p_created_at is null or p_created_at<now()-interval '15 minutes' or v_code !~ '^[A-Z0-9_-]{4,32}$' then return false;end if;
 if exists(select 1 from public.referral_attributions where referred_user_id=p_user_id) or exists(select 1 from public.reward_subscription_events where user_id=p_user_id) then return false;end if;
 select * into v_settings from public.reward_program_settings where id=true;if not coalesce(v_settings.enabled,false) or not coalesce(v_settings.referrals_enabled,false) then return false;end if;
 select * into v_ref from public.referral_codes where code=v_code and code_type='user' and is_active=true and (expires_at is null or expires_at>now()) for update;if not found then return false;end if;
 if v_ref.owner_user_id is not null and not private.reward_audience_allows(v_ref.owner_user_id,v_settings.audience_mode,v_settings.allowed_referrer_ids) then return false;end if;
 if v_ref.max_referrals is not null then select count(*)::integer into v_count from public.referral_attributions where referral_code=v_code;if v_count>=v_ref.max_referrals then return false;end if;end if;
 if v_ref.owner_user_id=p_user_id then return false;end if;
 if v_ref.owner_user_id is not null then perform pg_advisory_xact_lock(hashtextextended(v_ref.owner_user_id::text,12345));if v_settings.max_referrals_per_user is not null then select count(*)::integer into v_count from public.referral_attributions where referrer_user_id=v_ref.owner_user_id;if v_count>=v_settings.max_referrals_per_user then return false;end if;end if;end if;
 insert into public.referral_attributions(referrer_user_id,referred_user_id,referral_code) values(v_ref.owner_user_id,p_user_id,v_ref.code) on conflict(referred_user_id) do nothing returning id into v_attribution_id;if v_attribution_id is null then return false;end if;
 if coalesce(v_settings.referral_invitee_discount_percent,0)>0 then
  v_expires_at:=now()+interval '7 days';v_coupon_code:='IN'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
  insert into public.subscription_coupons(code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,created_by,applies_to_all,owner_user_id)
  values(v_coupon_code,'خصم المدعو الجديد','percent',v_settings.referral_invitee_discount_percent,now(),v_expires_at,1,true,p_user_id,cardinality(coalesce(v_settings.referral_invitee_plan_ids,'{}'::uuid[]))=0,p_user_id) returning id into v_coupon_id;
  if cardinality(coalesce(v_settings.referral_invitee_plan_ids,'{}'::uuid[]))>0 then insert into public.subscription_coupon_plans(coupon_id,plan_id) select v_coupon_id,x.plan_id from unnest(v_settings.referral_invitee_plan_ids) as x(plan_id);end if;
  insert into public.referral_invitee_benefits(attribution_id,referred_user_id,coupon_id,discount_percent,issued_at,expires_at) values(v_attribution_id,p_user_id,v_coupon_id,v_settings.referral_invitee_discount_percent,now(),v_expires_at);
 end if;return true;
end;$function$;