do $migration$
declare v_def text; v_before text;
begin
  v_def := pg_get_functiondef('private.dispatch_coupon_offer_to_users(text,uuid,text,uuid[])'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,
    'where p.id=any(p_recipient_ids) and p.account_type=''professional''' || chr(10) || '   and coalesce(p.role,'''')<>''admin'';',
    'where p.id=any(p_recipient_ids) and p.account_type=''professional''' || chr(10) || '   and coalesce(p.role,'''')<>''admin'';' || chr(10) ||
    ' if v_max_uses is not null then' || chr(10) ||
    '  if p_coupon_kind=''book'' then' || chr(10) ||
    '   v_ids:=array(select candidate from unnest(v_ids) candidate where (select count(*) from public.book_coupon_uses u where u.coupon_id=p_coupon_id and u.user_id=candidate and u.submitted_at is not null)<v_max_uses);' || chr(10) ||
    '  else' || chr(10) ||
    '   v_ids:=array(select candidate from unnest(v_ids) candidate where (select count(*) from public.subscription_coupon_uses u join public.subscriptions s on s.id=u.subscription_id where u.coupon_id=p_coupon_id and u.user_id=candidate and s.status in (''pending'',''paid''))<v_max_uses);' || chr(10) ||
    '  end if;' || chr(10) ||
    ' end if;');
  if v_def=v_before then raise exception 'Could not add targeted offer recipient filter'; end if;
  execute v_def;

  v_def := pg_get_functiondef('public.admin_send_communication_campaign(text,text,text,uuid,uuid[],text,uuid[])'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,
    '      )' || chr(10) || '  ), inserted as (',
    '      )' || chr(10) ||
    '      and (p_coupon_id is null' || chr(10) ||
    '        or (p_coupon_type=''book'' and (v_book_coupon.max_uses is null or (select count(*) from public.book_coupon_uses u where u.coupon_id=v_book_coupon.id and u.user_id=p.id and u.submitted_at is not null)<v_book_coupon.max_uses))' || chr(10) ||
    '        or (p_coupon_type=''subscription'' and (v_subscription_coupon.max_uses is null or (select count(*) from public.subscription_coupon_uses u join public.subscriptions s on s.id=u.subscription_id where u.coupon_id=v_subscription_coupon.id and u.user_id=p.id and s.status in (''pending'',''paid''))<v_subscription_coupon.max_uses)))' || chr(10) ||
    '  ), inserted as (');
  if v_def=v_before then raise exception 'Could not add manual campaign per-user recipient filter'; end if;
  execute v_def;
end
$migration$;