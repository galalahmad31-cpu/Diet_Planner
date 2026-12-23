do $migration$
declare v_def text; v_before text;
begin
  v_def := pg_get_functiondef('public.preview_book_coupon(uuid,text)'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,'where u.coupon_id=v_coupon.id and u.submitted_at is not null;','where u.coupon_id=v_coupon.id and u.user_id=v_user and u.submitted_at is not null;');
  if v_def = v_before then raise exception 'Could not patch preview_book_coupon usage scope'; end if;
  execute v_def;

  v_def := pg_get_functiondef('public.submit_book_coupon_order(uuid,text,text)'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,'where u.coupon_id=v_coupon.id and u.submitted_at is not null;','where u.coupon_id=v_coupon.id and u.user_id=v_user and u.submitted_at is not null;');
  if v_def = v_before then raise exception 'Could not patch submit_book_coupon_order usage scope'; end if;
  execute v_def;

  v_def := pg_get_functiondef('public.preview_subscription_coupon(uuid,text)'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,'where u.coupon_id=v_coupon.id and s.status in (''pending'',''paid'');','where u.coupon_id=v_coupon.id and u.user_id=v_user and s.status in (''pending'',''paid'');');
  if v_def = v_before then raise exception 'Could not patch preview_subscription_coupon usage scope'; end if;
  execute v_def;

  v_def := pg_get_functiondef('public.create_subscription(uuid,text,text,text,text)'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,'where u.coupon_id = v_coupon.id and s.status in (''pending'',''paid'');','where u.coupon_id = v_coupon.id and u.user_id = v_user_id and s.status in (''pending'',''paid'');');
  if v_def = v_before then raise exception 'Could not patch create_subscription usage scope'; end if;
  execute v_def;

  v_def := pg_get_functiondef('public.admin_update_book_coupon(uuid,jsonb,uuid[])'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,'  v_usage_count integer;','  v_usage_count integer;' || chr(10) || '  v_max_user_uses integer := 0;');
  v_def := replace(v_def,
    '  select count(*)::integer into v_usage_count from public.book_coupon_uses where coupon_id = p_coupon_id;',
    '  select count(*)::integer into v_usage_count from public.book_coupon_uses where coupon_id = p_coupon_id;' || chr(10) ||
    '  select coalesce(max(user_uses),0)::integer into v_max_user_uses from (select count(*)::integer as user_uses from public.book_coupon_uses where coupon_id = p_coupon_id and submitted_at is not null group by user_id) per_user;');
  v_def := replace(v_def,'  if v_max_uses is not null and v_max_uses < v_usage_count then','  if v_max_uses is not null and v_max_uses < v_max_user_uses then');
  if v_def = v_before then raise exception 'Could not patch admin_update_book_coupon per-user validation'; end if;
  execute v_def;

  v_def := pg_get_functiondef('public.admin_save_subscription_coupon(uuid,jsonb)'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,'  v_count integer := 0;','  v_count integer := 0;' || chr(10) || '  v_max_user_uses integer := 0;');
  v_def := replace(v_def,
    '    select count(*)::integer into v_count from public.subscription_coupon_uses where coupon_id=p_coupon_id;',
    '    select count(*)::integer into v_count from public.subscription_coupon_uses where coupon_id=p_coupon_id;' || chr(10) ||
    '    select coalesce(max(user_uses),0)::integer into v_max_user_uses from (select count(*)::integer as user_uses from public.subscription_coupon_uses u join public.subscriptions s on s.id=u.subscription_id where u.coupon_id=p_coupon_id and s.status in (''pending'',''paid'') group by u.user_id) per_user;');
  v_def := replace(v_def,'    if v_limit is not null and v_limit<v_count then','    if v_limit is not null and v_limit<v_max_user_uses then');
  if v_def = v_before then raise exception 'Could not patch admin_save_subscription_coupon per-user validation'; end if;
  execute v_def;
end
$migration$;
