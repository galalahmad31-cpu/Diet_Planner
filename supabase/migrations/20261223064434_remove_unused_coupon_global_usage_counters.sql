do $migration$
declare v_def text; v_before text;
begin
  v_def := pg_get_functiondef('private.dispatch_coupon_offer(text,uuid,text)'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,'v_owner uuid; v_max_uses integer; v_used integer:=0;','v_owner uuid; v_max_uses integer;');
  v_def := replace(v_def,'  select count(*)::integer into v_used from public.book_coupon_uses u where u.coupon_id=p_coupon_id and u.submitted_at is not null;' || chr(10),'');
  v_def := replace(v_def,'  select count(*)::integer into v_used from public.subscription_coupon_uses u join public.subscriptions s on s.id=u.subscription_id where u.coupon_id=p_coupon_id and s.status in (''pending'',''paid'');' || chr(10),'');
  if v_def=v_before then raise exception 'Could not clean dispatch_coupon_offer unused global counter'; end if;
  execute v_def;

  v_def := pg_get_functiondef('private.dispatch_coupon_offer_to_users(text,uuid,text,uuid[])'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,'v_owner uuid; v_max_uses integer; v_used integer:=0; v_ids uuid[];','v_owner uuid; v_max_uses integer; v_ids uuid[];');
  v_def := replace(v_def,'  select count(*)::integer into v_used from public.book_coupon_uses u' || chr(10) || '   where u.coupon_id=p_coupon_id and u.submitted_at is not null;' || chr(10),'');
  v_def := replace(v_def,'  select count(*)::integer into v_used from public.subscription_coupon_uses u' || chr(10) || '   join public.subscriptions s on s.id=u.subscription_id' || chr(10) || '   where u.coupon_id=p_coupon_id and s.status in (''pending'',''paid'');' || chr(10),'');
  if v_def=v_before then raise exception 'Could not clean dispatch_coupon_offer_to_users unused global counter'; end if;
  execute v_def;

  v_def := pg_get_functiondef('public.admin_send_communication_campaign(text,text,text,uuid,uuid[],text,uuid[])'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,'  v_used integer := 0;' || chr(10),'');
  if v_def=v_before then raise exception 'Could not clean admin_send_communication_campaign unused global counter'; end if;
  execute v_def;
end
$migration$;