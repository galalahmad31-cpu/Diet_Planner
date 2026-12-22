-- Auditable edit/delete lifecycle for already-sent communication campaigns.
alter table public.admin_communication_campaigns
  add column if not exists updated_at timestamptz;

create table if not exists public.admin_communication_campaign_audit (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null,
  action text not null check (action in ('updated','deleted')),
  actor_id uuid not null references auth.users(id) on delete restrict,
  before_state jsonb not null,
  after_state jsonb,
  affected_notification_count integer not null default 0 check (affected_notification_count >= 0),
  created_at timestamptz not null default now()
);

alter table public.admin_communication_campaign_audit enable row level security;
revoke all on table public.admin_communication_campaign_audit from public, anon, authenticated;

create or replace function public.admin_update_communication_campaign(
  p_campaign_id uuid,
  p_title text,
  p_body text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign public.admin_communication_campaigns%rowtype;
  v_count integer := 0;
  v_before jsonb;
  v_after jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can edit communication campaigns' using errcode='42501';
  end if;
  if p_campaign_id is null then raise exception 'معرف الإشعار غير صالح.'; end if;
  if p_title is null or char_length(btrim(p_title)) not between 3 and 160 then
    raise exception 'عنوان الإشعار يجب أن يكون بين 3 و160 حرفًا.';
  end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 500 then
    raise exception 'نص الإشعار يجب أن يكون بين 1 و500 حرف.';
  end if;

  select * into v_campaign
  from public.admin_communication_campaigns
  where id=p_campaign_id
  for update;
  if not found then raise exception 'الإشعار غير موجود؛ ربما تم حذفه بالفعل.'; end if;

  if v_campaign.coupon_code_snapshot is not null
     and position('كود الخصم: ' || v_campaign.coupon_code_snapshot in p_body)=0 then
    raise exception 'لا يمكن تغيير كود الكوبون المرتبط بالإشعار. احتفظ بسطر كود الخصم كما هو.';
  end if;

  v_before:=jsonb_build_object(
    'title',v_campaign.title,'body',v_campaign.body,'audience',v_campaign.audience,
    'event_type',v_campaign.event_type,'coupon_type',v_campaign.coupon_type,
    'coupon_code_snapshot',v_campaign.coupon_code_snapshot,
    'recipient_count',v_campaign.recipient_count,'sent_at',v_campaign.sent_at
  );

  update public.admin_communication_campaigns
  set title=btrim(p_title),body=btrim(p_body),updated_at=now()
  where id=p_campaign_id;

  update public.notifications
  set title=btrim(p_title),body=btrim(p_body)
  where source_key='admin_campaign:'||p_campaign_id::text
    and event_type=v_campaign.event_type;
  get diagnostics v_count=row_count;

  v_after:=jsonb_build_object(
    'title',btrim(p_title),'body',btrim(p_body),
    'updated_at',now(),'synchronized_notifications',v_count
  );
  insert into public.admin_communication_campaign_audit
    (campaign_id,action,actor_id,before_state,after_state,affected_notification_count)
  values(p_campaign_id,'updated',auth.uid(),v_before,v_after,v_count);

  return jsonb_build_object('success',true,'campaign_id',p_campaign_id,'updated_notifications',v_count);
end;
$$;

create or replace function public.admin_delete_communication_campaign(
  p_campaign_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign public.admin_communication_campaigns%rowtype;
  v_count integer := 0;
  v_before jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can delete communication campaigns' using errcode='42501';
  end if;
  if p_campaign_id is null then raise exception 'معرف الإشعار غير صالح.'; end if;

  select * into v_campaign
  from public.admin_communication_campaigns
  where id=p_campaign_id
  for update;
  if not found then raise exception 'الإشعار غير موجود؛ ربما تم حذفه بالفعل.'; end if;

  v_before:=jsonb_build_object(
    'title',v_campaign.title,'body',v_campaign.body,'audience',v_campaign.audience,
    'event_type',v_campaign.event_type,'coupon_type',v_campaign.coupon_type,
    'coupon_code_snapshot',v_campaign.coupon_code_snapshot,
    'recipient_count',v_campaign.recipient_count,'sent_at',v_campaign.sent_at,
    'updated_at',v_campaign.updated_at
  );

  delete from public.notifications
  where source_key='admin_campaign:'||p_campaign_id::text
    and event_type=v_campaign.event_type;
  get diagnostics v_count=row_count;

  insert into public.admin_communication_campaign_audit
    (campaign_id,action,actor_id,before_state,affected_notification_count)
  values(p_campaign_id,'deleted',auth.uid(),v_before,v_count);

  delete from public.admin_communication_campaigns where id=p_campaign_id;
  return jsonb_build_object('success',true,'campaign_id',p_campaign_id,'deleted_notifications',v_count);
end;
$$;

revoke all on function public.admin_update_communication_campaign(uuid,text,text) from public, anon;
revoke all on function public.admin_delete_communication_campaign(uuid) from public, anon;
grant execute on function public.admin_update_communication_campaign(uuid,text,text) to authenticated;
grant execute on function public.admin_delete_communication_campaign(uuid) to authenticated;
