-- One transaction boundary for notification-only, announcement-only, and combined publishing.
create or replace function public.admin_publish_communication(
  p_mode text,
  p_title text,
  p_body text,
  p_notification_audience text default null,
  p_recipient_ids uuid[] default null,
  p_coupon_id uuid default null,
  p_announcement_audience text default null,
  p_announcement_type text default null,
  p_announcement_priority integer default 0,
  p_announcement_expires_at timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_notice jsonb;
  v_announcement jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can publish communication' using errcode='42501';
  end if;
  if p_mode not in ('notification','announcement','both') then
    raise exception 'طريقة النشر غير صالحة';
  end if;
  if p_mode in ('notification','both') then
    if p_notification_audience is null then raise exception 'حدد جمهور الإشعار'; end if;
    select public.admin_send_communication_campaign(
      p_title,p_body,p_notification_audience,p_coupon_id,p_recipient_ids
    ) into v_notice;
  elsif p_coupon_id is not null or p_recipient_ids is not null then
    raise exception 'الكوبون والمستلمون المحددون يتطلبان نشر إشعار';
  end if;

  if p_mode in ('announcement','both') then
    if p_announcement_audience is null then raise exception 'حدد مكان ظهور الإعلان'; end if;
    if p_mode='both' and p_notification_audience='active_subscribers' then
      -- The announcement audience remains explicitly chosen; notification targeting is independent.
      null;
    end if;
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
    'announcement_id',v_announcement->'announcement_id'
  );
end;
$$;
revoke all on function public.admin_publish_communication(text,text,text,uuid[],uuid,text,text,integer,timestamptz) from public, anon;
grant execute on function public.admin_publish_communication(text,text,text,uuid[],uuid,text,text,integer,timestamptz) to authenticated;
