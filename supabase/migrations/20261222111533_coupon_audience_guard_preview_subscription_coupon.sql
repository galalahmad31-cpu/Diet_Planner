CREATE OR REPLACE FUNCTION public.preview_subscription_coupon(p_plan_id uuid, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid:=auth.uid();
  v_plan public.subscription_plans%rowtype;
  v_coupon public.subscription_coupons%rowtype;
  v_used integer;
  v_original numeric(12,2);
  v_discount numeric(12,2);
  v_final numeric(12,2);
begin
  if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
  select * into v_plan from public.subscription_plans where id=p_plan_id and is_active=true;
  if not found or v_plan.is_free_trial or v_plan.price<=0 then raise exception 'plan_not_eligible_for_coupon' using errcode='22023'; end if;
  select * into v_coupon from public.subscription_coupons where upper(code)=upper(btrim(coalesce(p_code,''))) limit 1;
  if not found or not v_coupon.is_active or (v_coupon.owner_user_id is not null and v_coupon.owner_user_id<>v_user)
    or (v_coupon.starts_at is not null and now()<v_coupon.starts_at)
    or (v_coupon.expires_at is not null and now()>v_coupon.expires_at) then
    raise exception 'coupon_invalid_or_expired' using errcode='22023';
  end if;
  if not private.is_coupon_audience_eligible('subscription',v_coupon.id,v_user) then raise exception 'coupon_not_available_for_account' using errcode='42501'; end if;
  if not v_coupon.applies_to_all and not exists(select 1 from public.subscription_coupon_plans cp where cp.coupon_id=v_coupon.id and cp.plan_id=v_plan.id) then
    raise exception 'coupon_not_valid_for_selected_plan' using errcode='22023';
  end if;
  select count(*)::integer into v_used from public.subscription_coupon_uses u join public.subscriptions s on s.id=u.subscription_id
    where u.coupon_id=v_coupon.id and s.status in ('pending','paid');
  if v_coupon.max_uses is not null and v_used>=v_coupon.max_uses then raise exception 'coupon_usage_limit_reached' using errcode='22023'; end if;
  select a.original_amount,a.discount_amount,a.final_amount
  into v_original,v_discount,v_final
  from private.calculate_coupon_amounts(v_plan.price,v_coupon.discount_type,v_coupon.discount_value) a;
  return jsonb_build_object('coupon_id',v_coupon.id,'code',upper(btrim(p_code)),'title',v_coupon.title,
    'original_amount',v_original,'discount_amount',v_discount,'final_amount',v_final);
end;
$function$
;