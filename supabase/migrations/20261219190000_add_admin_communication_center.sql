-- Admin communication center: secure campaign delivery using existing coupons.
alter table public.notifications
  drop constraint if exists notifications_event_type_check;
alter table public.notifications
  add constraint notifications_event_type_check
  check (event_type = any (array[
    'message_received','nutrition_plan_published',
    'calculated_follow_up_today','calculated_follow_up_tomorrow',
    'calculated_subscription','admin_message','admin_book_offer'
  ]::text[]));

create table if not exists public.admin_communication_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  body text not null check (char_length(btrim(body)) between 1 and 500),
  audience text not null check (audience in ('all','active_subscribers','professionals','patients')),
  event_type text not null check (event_type in ('admin_message','admin_book_offer')),
  coupon_id uuid null references public.book_coupons(id) on delete set null,
  recipient_count integer not null default 0 check (recipient_count >= 0),
  sent_by uuid not null references auth.users(id) on delete restrict,
  sent_at timestamptz not null default now()
);

alter table public.admin_communication_campaigns enable row level security;
revoke all on public.admin_communication_campaigns from anon, authenticated;
grant select on public.admin_communication_campaigns to authenticated;
drop policy if exists admin_read_communication_campaigns on public.admin_communication_campaigns;
create policy admin_read_communication_campaigns
  on public.admin_communication_campaigns
  for select to authenticated
  using ((select public.is_admin()));

create or replace function public.admin_send_communication_campaign(
  p_title text,
  p_body text,
  p_audience text,
  p_coupon_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign_id uuid;
  v_event_type text;
  v_body text;
  v_coupon public.book_coupons%rowtype;
  v_count integer := 0;
  v_used integer := 0;
  v_books text;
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
  if p_audience is null or p_audience not in ('all','active_subscribers','professionals','patients') then
    raise exception 'Invalid communication audience';
  end if;

  if p_coupon_id is not null then
    select * into v_coupon from public.book_coupons
    where id=p_coupon_id and is_active=true
      and (starts_at is null or starts_at<=now())
      and (expires_at is null or expires_at>now());
    if not found then raise exception 'الكوبون غير نشط أو غير صالح حاليًا'; end if;
    select count(*)::integer into v_used
    from public.book_coupon_uses u
    where u.coupon_id=v_coupon.id and u.submitted_at is not null;
    if v_coupon.max_uses is not null and v_used>=v_coupon.max_uses then
      raise exception 'اكتمل الحد الأقصى لاستخدام هذا الكوبون';
    end if;
    if not v_coupon.applies_to_all then
      select string_agg(b.title, '، ' order by b.title) into v_books
      from public.book_coupon_books cb
      join public.books b on b.id=cb.book_id
      where cb.coupon_id=v_coupon.id;
    end if;
    v_event_type := 'admin_book_offer';
    v_body := left(btrim(p_body)||
      case when v_books is not null then E'\nالكتب: '||v_books else '' end||
      E'\nكود الخصم: '||v_coupon.code,500);
  else
    v_event_type := 'admin_message';
    v_body := btrim(p_body);
  end if;

  insert into public.admin_communication_campaigns
    (title,body,audience,event_type,coupon_id,sent_by)
  values
    (btrim(p_title),v_body,p_audience,v_event_type,p_coupon_id,auth.uid())
  returning id into v_campaign_id;

  with target_users as (
    select p.id
    from public.profiles p
    where p.role <> 'admin'
      and (
        p_audience='all'
        or (p_audience='professionals' and p.account_type='professional')
        or (p_audience='patients' and p.account_type='patient')
        or (p_audience='active_subscribers'
          and exists (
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
    'event_type',v_event_type
  );
end;
$$;

revoke all on function public.admin_send_communication_campaign(text,text,text,uuid) from public, anon;
grant execute on function public.admin_send_communication_campaign(text,text,text,uuid) to authenticated;
