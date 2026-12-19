-- Extend the existing communication workflow to both coupon domains.
-- Preserve old campaign references while replacing the ambiguous polymorphic coupon_id.
alter table public.admin_communication_campaigns
  add column if not exists coupon_type text,
  add column if not exists coupon_code_snapshot text,
  add column if not exists book_coupon_id uuid,
  add column if not exists subscription_coupon_id uuid;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='admin_communication_campaigns' and column_name='coupon_id'
  ) then
    update public.admin_communication_campaigns c
    set book_coupon_id=c.coupon_id,
        coupon_type='book',
        coupon_code_snapshot=b.code
    from public.book_coupons b
    where b.id=c.coupon_id and c.coupon_id is not null;
    alter table public.admin_communication_campaigns
      drop constraint if exists admin_communication_campaigns_coupon_id_fkey;
    alter table public.admin_communication_campaigns drop column coupon_id;
  end if;
end $$;

alter table public.admin_communication_campaigns
  add constraint admin_communication_campaigns_book_coupon_id_fkey
    foreign key (book_coupon_id) references public.book_coupons(id) on delete set null,
  add constraint admin_communication_campaigns_subscription_coupon_id_fkey
    foreign key (subscription_coupon_id) references public.subscription_coupons(id) on delete set null,
  add constraint admin_communication_campaigns_coupon_type_check
    check (
      (coupon_type is null and book_coupon_id is null and subscription_coupon_id is null)
      or (coupon_type='book' and book_coupon_id is not null and subscription_coupon_id is null)
      or (coupon_type='subscription' and subscription_coupon_id is not null and book_coupon_id is null)
    );

alter table public.admin_communication_campaigns
  drop constraint if exists admin_communication_campaigns_event_type_check;
alter table public.admin_communication_campaigns
  add constraint admin_communication_campaigns_event_type_check
  check (event_type in ('admin_message','admin_book_offer','admin_subscription_offer'));

alter table public.notifications
  drop constraint if exists notifications_event_type_check;
alter table public.notifications
  add constraint notifications_event_type_check
  check (event_type = any (array[
    'message_received','nutrition_plan_published',
    'calculated_follow_up_today','calculated_follow_up_tomorrow',
    'calculated_subscription','admin_message','admin_book_offer',
    'admin_subscription_offer'
  ]::text[]));

drop function if exists public.admin_publish_communication(text,text,text,text,uuid[],uuid,text,text,integer,timestamptz);
drop function if exists public.admin_send_communication_campaign(text,text,text,uuid,uuid[]);

create function public.admin_send_communication_campaign(
  p_title text,
  p_body text,
  p_audience text,
  p_coupon_id uuid default null,
  p_recipient_ids uuid[] default null,
  p_coupon_type text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign_id uuid;
  v_event_type text := 'admin_message';
  v_body text := btrim(coalesce(p_body,''));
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

  if p_coupon_id is null and p_coupon_type is not null then
    raise exception 'نوع الكوبون غير متوافق مع الاختيار.';
  end if;
  if p_coupon_id is not null and (p_coupon_type is null or p_coupon_type not in ('book','subscription')) then
    raise exception 'حدد نوع الكوبون بصورة صحيحة.';
  end if;

  if p_coupon_type = 'book' then
    select * into v_book_coupon
    from public.book_coupons
    where id=p_coupon_id and is_active=true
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
    v_body := left(btrim(p_body) ||
      E'\nنوع الكوبون: كتب' ||
      case when v_books is not null then E'\nالكتب: '||v_books else '' end ||
      E'\nكود الخصم: '||v_coupon_code,500);

  elsif p_coupon_type = 'subscription' then
    select * into v_subscription_coupon
    from public.subscription_coupons
    where id=p_coupon_id and is_active=true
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
    v_body := left(btrim(p_body) ||
      E'\nنوع الكوبون: اشتراك' ||
      E'\nكود الخصم: '||v_coupon_code,500);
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
$$;

revoke all on function public.admin_send_communication_campaign(text,text,text,uuid,uuid[],text) from public, anon;
grant execute on function public.admin_send_communication_campaign(text,text,text,uuid,uuid[],text) to authenticated;

create function public.admin_publish_communication(
  p_mode text,
  p_title text,
  p_body text,
  p_notification_audience text default null,
  p_recipient_ids uuid[] default null,
  p_coupon_id uuid default null,
  p_announcement_audience text default null,
  p_announcement_type text default null,
  p_announcement_priority integer default 0,
  p_announcement_expires_at timestamptz default null,
  p_coupon_type text default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_notice jsonb;
  v_announcement jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can publish communication' using errcode='42501';
  end if;
  if p_mode is null or p_mode not in ('notification','announcement','both') then
    raise exception 'طريقة النشر غير صالحة';
  end if;
  if p_mode in ('notification','both') then
    if p_notification_audience is null then raise exception 'حدد جمهور الإشعار'; end if;
    select public.admin_send_communication_campaign(
      p_title,p_body,p_notification_audience,p_coupon_id,p_recipient_ids,p_coupon_type
    ) into v_notice;
  elsif p_coupon_id is not null or p_coupon_type is not null or p_recipient_ids is not null then
    raise exception 'الكوبون والمستلمون المحددون يتطلبان نشر إشعار';
  end if;

  if p_mode in ('announcement','both') then
    if p_announcement_audience is null then raise exception 'حدد مكان ظهور الإعلان'; end if;
    select public.admin_publish_announcement(
      null,p_title,p_body,p_announcement_type,p_announcement_audience,
      true,coalesce(p_announcement_priority,0),p_announcement_expires_at,false
    ) into v_announcement;
  end if;

  return jsonb_build_object(
    'success',true,
    'campaign_id',v_notice->'campaign_id',
    'recipient_count',v_notice->'recipient_count',
    'event_type',v_notice->'event_type',
    'coupon_type',v_notice->'coupon_type',
    'coupon_code',v_notice->'coupon_code',
    'announcement_id',v_announcement->'announcement_id'
  );
end;
$$;

revoke all on function public.admin_publish_communication(text,text,text,text,uuid[],uuid,text,text,integer,timestamptz,text) from public, anon;
grant execute on function public.admin_publish_communication(text,text,text,text,uuid[],uuid,text,text,integer,timestamptz,text) to authenticated;
