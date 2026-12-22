-- Fix the notification dispatcher NULL type and safely backfill only currently actionable targeted coupons.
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
 where p.id=any(p_recipient_ids) and p.account_type='professional' and coalesce(p.role,'')<>'admin'
 on conflict(recipient_id,source_key) do nothing;
 get diagnostics v_count = row_count;
 return v_count;
end;
$$;
revoke all on function private.dispatch_promotion_notifications(text,text,text,text,uuid[]) from public,anon,authenticated;
grant execute on function private.dispatch_promotion_notifications(text,text,text,text,uuid[]) to postgres;

DO $$
DECLARE
 v_coupon record;
 v_ids uuid[];
BEGIN
 FOR v_coupon IN
  SELECT r.coupon_kind,r.coupon_id,r.audience_mode,r.included_user_ids,r.excluded_user_ids,
   c.code,c.is_active,c.starts_at,c.expires_at,c.owner_user_id,c.max_uses,
   CASE WHEN r.coupon_kind='book' THEN
    (SELECT count(*) FROM public.book_coupon_uses u WHERE u.coupon_id=c.id AND u.submitted_at IS NOT NULL)
   ELSE
    (SELECT count(*) FROM public.subscription_coupon_uses u
     JOIN public.subscriptions s ON s.id=u.subscription_id
     WHERE u.coupon_id=c.id AND s.status IN ('pending','paid'))
   END AS used_count
  FROM public.coupon_audience_rules r
  JOIN LATERAL (
   SELECT b.id,b.code,b.is_active,b.starts_at,b.expires_at,b.owner_user_id,b.max_uses
   FROM public.book_coupons b WHERE r.coupon_kind='book' AND b.id=r.coupon_id
   UNION ALL
   SELECT s.id,s.code,s.is_active,s.starts_at,s.expires_at,s.owner_user_id,s.max_uses
   FROM public.subscription_coupons s WHERE r.coupon_kind='subscription' AND s.id=r.coupon_id
  ) c ON true
  WHERE r.audience_mode IN ('selected','all_professionals')
    AND c.is_active AND c.owner_user_id IS NULL
    AND (c.starts_at IS NULL OR c.starts_at<=now())
    AND (c.expires_at IS NULL OR c.expires_at>now())
 LOOP
  IF v_coupon.max_uses IS NOT NULL AND v_coupon.used_count>=v_coupon.max_uses THEN CONTINUE; END IF;
  SELECT coalesce(array_agg(p.id),'{}'::uuid[]) INTO v_ids
  FROM public.profiles p
  WHERE p.account_type='professional' AND coalesce(p.role,'')<>'admin'
    AND (v_coupon.audience_mode='all_professionals'
      OR p.id=ANY(coalesce(v_coupon.included_user_ids,'{}'::uuid[])))
    AND NOT (p.id=ANY(coalesce(v_coupon.excluded_user_ids,'{}'::uuid[])));
  PERFORM private.dispatch_promotion_notifications(
   'promotion_offer',
   'promotion:coupon:'||v_coupon.coupon_kind||':'||v_coupon.coupon_id::text,
   'عرض جديد متاح لك',
   'تم تخصيص كوبون '||coalesce(v_coupon.code,'')||' لك. افتح العروض والمكافآت لمعرفة قيمة الخصم والمنتجات المشمولة وشروط الاستخدام.',
   v_ids
  );
 END LOOP;

 DELETE FROM public.notifications n
 WHERE n.read_at IS NULL AND n.event_type='promotion_offer'
   AND n.source_key LIKE 'promotion:coupon:%'
   AND NOT EXISTS (
    SELECT 1
    FROM public.coupon_audience_rules r
    JOIN LATERAL (
     SELECT b.id,b.is_active,b.starts_at,b.expires_at,b.owner_user_id,b.max_uses,
      (SELECT count(*) FROM public.book_coupon_uses u WHERE u.coupon_id=b.id AND u.submitted_at IS NOT NULL) used_count
     FROM public.book_coupons b WHERE r.coupon_kind='book' AND b.id=r.coupon_id
     UNION ALL
     SELECT s.id,s.is_active,s.starts_at,s.expires_at,s.owner_user_id,s.max_uses,
      (SELECT count(*) FROM public.subscription_coupon_uses u
       JOIN public.subscriptions sub ON sub.id=u.subscription_id
       WHERE u.coupon_id=s.id AND sub.status IN ('pending','paid')) used_count
     FROM public.subscription_coupons s WHERE r.coupon_kind='subscription' AND s.id=r.coupon_id
    ) c ON true
    JOIN public.profiles p ON p.id=n.recipient_id
    WHERE n.source_key='promotion:coupon:'||r.coupon_kind||':'||r.coupon_id::text
      AND c.is_active AND c.owner_user_id IS NULL
      AND (c.starts_at IS NULL OR c.starts_at<=now())
      AND (c.expires_at IS NULL OR c.expires_at>now())
      AND (c.max_uses IS NULL OR c.used_count<c.max_uses)
      AND p.account_type='professional' AND coalesce(p.role,'')<>'admin'
      AND (r.audience_mode='all_professionals'
        OR (r.audience_mode='selected' AND p.id=ANY(coalesce(r.included_user_ids,'{}'::uuid[]))))
      AND NOT (p.id=ANY(coalesce(r.excluded_user_ids,'{}'::uuid[])))
   );

 DELETE FROM public.notifications
 WHERE read_at IS NULL
  AND ((event_type='referral_program_enabled'
        AND NOT EXISTS (SELECT 1 FROM public.reward_program_settings s
                        WHERE s.id=true AND s.enabled AND s.referrals_enabled))
    OR (event_type='loyalty_program_enabled'
        AND NOT EXISTS (SELECT 1 FROM public.reward_program_settings s
                        WHERE s.id=true AND s.enabled AND s.loyalty_enabled)));
END $$;