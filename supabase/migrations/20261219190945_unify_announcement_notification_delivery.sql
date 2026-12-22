-- Atomically save an announcement and optionally notify its audience.
-- One stable source_key per announcement prevents duplicate in-app notifications.
create or replace function public.admin_publish_announcement(
  p_announcement_id uuid,
  p_title text,
  p_content text,
  p_type text,
  p_audience text,
  p_is_active boolean,
  p_priority integer,
  p_expires_at timestamptz default null,
  p_send_notification boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_announcement public.announcements%rowtype;
  v_count integer := 0;
  v_now timestamptz := now();
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can publish announcements' using errcode = '42501';
  end if;

  if p_title is null or char_length(btrim(p_title)) not between 3 and 140 then
    raise exception 'عنوان الإعلان يجب أن يكون بين 3 و140 حرفًا';
  end if;
  if p_content is null or char_length(btrim(p_content)) not between 1 and 5000 then
    raise exception 'نص الإعلان يجب أن يكون بين 1 و5000 حرف';
  end if;
  if p_type is null or p_type not in ('update','announcement','tip','alert') then
    raise exception 'نوع الإعلان غير صالح';
  end if;
  if p_audience is null or p_audience not in ('patient','professional','both') then
    raise exception 'الجمهور المحدد للإعلان غير صالح';
  end if;
  if p_priority is null or p_priority not between 0 and 100 then
    raise exception 'الأولوية يجب أن تكون بين 0 و100';
  end if;

  if p_announcement_id is null then
    insert into public.announcements
      (title,content,type,audience,is_active,priority,expires_at,created_by,starts_at,updated_at)
    values
      (btrim(p_title),btrim(p_content),p_type,p_audience,coalesce(p_is_active,false),
       p_priority,p_expires_at,auth.uid(),v_now,v_now)
    returning * into v_announcement;
  else
    select * into v_announcement
    from public.announcements
    where id = p_announcement_id
    for update;
    if not found then
      raise exception 'الإعلان المطلوب غير موجود';
    end if;

    update public.announcements
    set title=btrim(p_title),
        content=btrim(p_content),
        type=p_type,
        audience=p_audience,
        is_active=coalesce(p_is_active,false),
        priority=p_priority,
        expires_at=p_expires_at,
        updated_at=v_now
    where id=p_announcement_id
    returning * into v_announcement;
  end if;

  if v_announcement.expires_at is not null
     and v_announcement.expires_at <= v_announcement.starts_at then
    raise exception 'تاريخ انتهاء الإعلان يجب أن يكون بعد تاريخ بدايته';
  end if;

  if coalesce(p_send_notification,false)
     and v_announcement.is_active
     and v_announcement.starts_at <= v_now
     and (v_announcement.expires_at is null or v_announcement.expires_at > v_now) then

    insert into public.notifications
      (recipient_id,actor_id,event_type,title,body,source_key)
    select p.id,auth.uid(),'admin_message',v_announcement.title,
           v_announcement.content,'admin_announcement:'||v_announcement.id::text
    from public.profiles p
    where p.role is distinct from 'admin'
      and p.account_type in ('patient','professional')
      and (
        v_announcement.audience='both'
        or (v_announcement.audience='patient' and p.account_type='patient')
        or (v_announcement.audience='professional' and p.account_type='professional')
      )
    on conflict (recipient_id,source_key) do update
      set title=excluded.title,
          body=excluded.body,
          actor_id=excluded.actor_id;

    get diagnostics v_count = row_count;
  end if;

  return jsonb_build_object(
    'success',true,
    'announcement_id',v_announcement.id,
    'recipient_count',v_count,
    'notification_sent',(v_count > 0)
  );
end;
$$;

revoke all on function public.admin_publish_announcement(uuid,text,text,text,text,boolean,integer,timestamptz,boolean) from public, anon;
grant execute on function public.admin_publish_announcement(uuid,text,text,text,text,boolean,integer,timestamptz,boolean) to authenticated;
