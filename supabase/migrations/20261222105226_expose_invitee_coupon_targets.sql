create or replace function public.get_my_referral_invitee_benefit()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_result jsonb;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select jsonb_build_object(
    'code', c.code,
    'discount_percent', b.discount_percent,
    'expires_at', b.expires_at,
    'issued_at', b.issued_at,
    'starts_at', c.starts_at,
    'coupon_id', c.id,
    'target_type', 'subscription',
    'applies_to_all', c.applies_to_all,
    'target_items', case
      when c.applies_to_all then '[]'::jsonb
      else coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
        from public.subscription_coupon_plans cp
        join public.subscription_plans p on p.id = cp.plan_id
        where cp.coupon_id = c.id
      ), '[]'::jsonb)
    end
  ) into v_result
  from public.referral_invitee_benefits b
  join public.subscription_coupons c on c.id = b.coupon_id
  where b.referred_user_id = v_user
    and b.redeemed_at is null
    and b.expires_at > now()
    and c.is_active = true
    and (c.expires_at is null or c.expires_at > now())
  order by b.issued_at desc
  limit 1;

  return coalesce(v_result, 'null'::jsonb);
end;
$function$;

revoke all on function public.get_my_referral_invitee_benefit() from public, anon;
grant execute on function public.get_my_referral_invitee_benefit() to authenticated;
