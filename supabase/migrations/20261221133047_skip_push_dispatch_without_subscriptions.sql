-- Avoid invoking the push Edge Function when the recipient has no opted-in device.
create or replace function private.dispatch_push_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  if not exists (
    select 1 from public.push_subscriptions s
    where s.user_id = new.recipient_id
  ) then
    return new;
  end if;

  select c.webhook_secret into v_secret
  from private.push_config c
  where c.singleton = true;

  if v_secret is null then
    return new;
  end if;

  perform net.http_post(
    url := 'https://zwxnmnfoknfbzvptnpmv.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dp-push-secret', v_secret
    ),
    body := jsonb_build_object('notification_id', new.id)
  );

  return new;
end;
$$;
revoke all on function private.dispatch_push_notification() from public, anon, authenticated, service_role;
