CREATE OR REPLACE FUNCTION public.admin_send_communication_campaign(p_title text, p_body text, p_audience text, p_coupon_id uuid DEFAULT NULL::uuid, p_recipient_ids uuid[] DEFAULT NULL::uuid[], p_coupon_type text DEFAULT NULL::text, p_excluded_recipient_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_campaign_id uuid;
  v_event_type text := 'admin_message';
  v_body text := btrim(coalesce(p_body,''));
  v_suffix text := '';
  v_count integer := 0;
  v_valid_recipient_count integer := 0;
  v_coupon_code text;
  v_books text;
  v_book_coupon public.book_coupons%rowtype;
  v_subscription_coupon public.subscription_coupons%rowtype;
  v_used integer := 0;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can send communication campaigns' using errcode='42501';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 3 and 160 then
    raise exception 'عنوان الرسالة يجب أن يكون بين 3 و160 حرفًا';
  end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 500 then
    raise exception 'نص الرسالة يجب ألا يتجاوز 500 حرف';
  end if;
  if p_audience is null or p_audience not in ('all','active_subscribers','professionals','patients','selected_users') then
    raise exception 'Invalid communication audience';
  end if;

  if p_audience = 'selected_users' then
    if p_recipient_ids is null or cardinality(p_recipient_ids) = 0 then
      raise exception 'يجب اختيار مستخدم واحد على الأقل';
    end if;
    if cardinality(p_recipient_ids) > 500 then
      raise exception 'يمكن اختيار 500 مستخدم كحد أقصى في الحملة الواحدة';
    end if;
    if array_position(p_recipient_ids, null) is not null then
      raise exception 'قائمة المستخدمين المحددين غير صالحة';
    end if;
    select count(distinct p.id)::integer into v_valid_recipient_count
    from public.profiles p
    where p.id = any(p_recipient_ids)
      and p.role is distinct from 'admin';
    if v_valid_recipient_count <> cardinality(p_recipient_ids) then
      raise exception 'تحتوي قائمة المستلمين على حساب غير صالح أو حساب إدارة أو معرف مكرر';
    end if;
  elsif p_recipient_ids is not null then
    raise exception 'لا ترسل قائمة مستخدمين عند اختيار جمهور عام';
  end if;

  if p_excluded_recipient_ids is not null then
    if cardinality(p_excluded_recipient_ids) > 500 then
      raise exception 'يمكن استثناء 500 مستخدم كحد أقصى';
    end if;
    if array_position(p_excluded_recipient_ids, null) is not null
       or cardinality(p_excluded_recipient_ids) <> (select count(distinct x) from unnest(p_excluded_recipient_ids) x) then
      raise exception 'قائمة الاستثناءات غير صالحة أو تحتوي على تكرار';
    end if;
    select count(*)::integer into v_valid_recipient_count
    from public.profiles p
    where p.id = any(p_excluded_recipient_ids)
      and p.role is distinct from 'admin';
    if v_valid_recipient_count <> cardinality(p_excluded_recipient_ids) then
      raise exception 'تحتوي قائمة الاستثناءات على حساب غير صالح أو حساب إدارة';
    end if;
    if p_audience = 'selected_users'
       and p_recipient_ids && p_excluded_recipient_ids then
      raise exception 'لا يمكن اختيار المستخدم نفسه ضمن الجمهور والاستثناءات';
    end if;
  end if;

  if p_coupon_id is null and p_coupon_type is not null then
    raise exception 'نوع الكوبون غير متوافق مع الاختيار.';
  end if;
  if p_coupon_id is not null and (p_coupon_type is null or p_coupon_type not in ('book','subscription')) then
    raise exception 'حدد نوع الكوبون بصورة صحيحة.';
  end if;

  if p_coupon_type = 'book' then
    select * into v_book_coupon
    from public.book_coupons
    where id=p_coupon_id and owner_user_id is null and is_active=true
      and (starts_at is null or starts_at<=now())
      and (expires_at is null or expires_at>now());
    if not found then raise exception 'كوبون الكتب غير نشط أو غير صالح حاليًا'; end if;

    select count(*)::integer into v_used
    from public.book_coupon_uses u
    where u.coupon_id=v_book_coupon.id and u.submitted_at is not null;
    if v_book_coupon.max_uses is not null and v_used>=v_book_coupon.max_uses then
      raise exception 'اكتمل الحد الأقصى لاستخدام كوبون الكتب';
    end if;

    if not v_book_coupon.applies_to_all then
      select string_agg(b.title, '، ' order by b.title) into v_books
      from public.book_coupon_books cb
      join public.books b on b.id=cb.book_id
      where cb.coupon_id=v_book_coupon.id;
    end if;
    v_coupon_code := v_book_coupon.code;
    v_event_type := 'admin_book_offer';
    v_suffix := E'\nنوع الكوبون: كتب' ||
      case when v_books is not null then E'\nالكتب: '||v_books else '' end ||
      E'\nكود الخصم: '||v_coupon_code;

  elsif p_coupon_type = 'subscription' then
    select * into v_subscription_coupon
    from public.subscription_coupons
    where id=p_coupon_id and owner_user_id is null and is_active=true
      and (starts_at is null or starts_at<=now())
      and (expires_at is null or expires_at>now());
    if not found then raise exception 'كوبون الاشتراك غير نشط أو غير صالح حاليًا'; end if;

    select count(*)::integer into v_used
    from public.subscription_coupon_uses u
    join public.subscriptions s on s.id=u.subscription_id
    where u.coupon_id=v_subscription_coupon.id and s.status in ('pending','paid');
    if v_subscription_coupon.max_uses is not null and v_used>=v_subscription_coupon.max_uses then
      raise exception 'اكتمل الحد الأقصى لاستخدام كوبون الاشتراك';
    end if;

    v_coupon_code := v_subscription_coupon.code;
    v_event_type := 'admin_subscription_offer';
    v_suffix := E'\nنوع الكوبون: اشتراك' || E'\nكود الخصم: '||v_coupon_code;
  end if;

  if v_suffix <> '' then
    if char_length(v_suffix)>=500 then raise exception 'بيانات الكوبون أطول من الحد المسموح للإشعار.'; end if;
    if char_length(v_body)+char_length(v_suffix)>500 then
      raise exception 'اختصر نص الإشعار لإتاحة مساحة لبيانات الكوبون وكوده (حد الإشعار 500 حرف).';
    end if;
    v_body := v_body || v_suffix;
  end if;

  insert into public.admin_communication_campaigns
    (title,body,audience,event_type,coupon_type,book_coupon_id,subscription_coupon_id,coupon_code_snapshot,sent_by)
  values
    (btrim(p_title),v_body,p_audience,v_event_type,p_coupon_type,
     case when p_coupon_type='book' then p_coupon_id end,
     case when p_coupon_type='subscription' then p_coupon_id end,
     v_coupon_code,auth.uid())
  returning id into v_campaign_id;

  with target_users as (
    select p.id
    from public.profiles p
    where p.role is distinct from 'admin'
      and (p_excluded_recipient_ids is null or not (p.id = any(p_excluded_recipient_ids)))
      and (
        p_audience='all'
        or (p_audience='professionals' and p.account_type='professional')
        or (p_audience='patients' and p.account_type='patient')
        or (p_audience='selected_users' and p.id=any(p_recipient_ids))
        or (p_audience='active_subscribers' and exists (
          select 1 from public.subscriptions s
          where s.user_id=p.id and s.status='paid'
            and s.start_date<=current_date and s.expiry_date>=current_date
        ))
      )
  ), inserted as (
    insert into public.notifications
      (recipient_id,actor_id,event_type,title,body,source_key)
    select t.id,auth.uid(),v_event_type,btrim(p_title),v_body,
      'admin_campaign:'||v_campaign_id::text
    from target_users t
    where t.id<>auth.uid()
    on conflict (recipient_id,source_key) do nothing
    returning 1
  )
  select count(*) into v_count from inserted;

  update public.admin_communication_campaigns
  set recipient_count=v_count where id=v_campaign_id;

  return jsonb_build_object(
    'success',true,'campaign_id',v_campaign_id,'recipient_count',v_count,
    'event_type',v_event_type,'coupon_type',p_coupon_type,'coupon_code',v_coupon_code
  );
end;
$function$
;