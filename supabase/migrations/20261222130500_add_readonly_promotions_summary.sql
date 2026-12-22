-- Read-only summary for the professional home entry.
-- Reuses the existing eligibility-aware coupon and invitee-benefit queries.
create or replace function public.get_my_promotions_summary()
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
 v_user uuid := auth.uid();
 v_settings public.reward_program_settings%rowtype;
 v_offers jsonb;
 v_invitee_benefit jsonb;
 v_unread_count integer := 0;
 v_referrals_enabled boolean := false;
 v_loyalty_enabled boolean := false;
begin
 if v_user is null then
  raise exception 'Authentication required' using errcode='28000';
 end if;

 select * into v_settings
 from public.reward_program_settings
 where id=true;

 v_referrals_enabled := coalesce(v_settings.enabled,false)
  and coalesce(v_settings.referrals_enabled,false)
  and (coalesce(v_settings.audience_mode,'all')='all'
   or v_user=any(coalesce(v_settings.allowed_referrer_ids,'{}'::uuid[])));

 v_loyalty_enabled := coalesce(v_settings.enabled,false)
  and coalesce(v_settings.loyalty_enabled,false)
  and (coalesce(v_settings.loyalty_audience_mode,'all')='all'
   or v_user=any(coalesce(v_settings.loyalty_allowed_user_ids,'{}'::uuid[])));

 v_offers := public.get_my_available_coupons();
 v_invitee_benefit := public.get_my_referral_invitee_benefit();

 select count(*)::integer into v_unread_count
 from public.notifications
 where recipient_id=v_user
  and read_at is null
  and event_type in ('promotion_offer','referral_program_enabled','loyalty_program_enabled');

 return jsonb_build_object(
  'available_offer_count',
   coalesce(jsonb_array_length(coalesce(v_offers,'[]'::jsonb)),0)
   + case when nullif(v_invitee_benefit->>'code','') is not null then 1 else 0 end,
  'new_count',coalesce(v_unread_count,0),
  'referrals_enabled',v_referrals_enabled,
  'loyalty_enabled',v_loyalty_enabled
 );
end;
$$;

revoke all on function public.get_my_promotions_summary() from public,anon;
grant execute on function public.get_my_promotions_summary() to authenticated;
