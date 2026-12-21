-- One Web Push delivery path layered onto the existing notifications table.
-- Private VAPID configuration is provisioned separately and is never committed here.
create extension if not exists pg_net with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.push_config (
  singleton boolean primary key default true check (singleton),
  vapid_public_key text not null,
  vapid_private_key text not null,
  vapid_subject text not null,
  webhook_secret text not null,
  created_at timestamptz not null default now()
);
revoke all on private.push_config from public, anon, authenticated, service_role;
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_length check (char_length(endpoint) between 20 and 2048),
  constraint push_subscriptions_keys_nonempty check (char_length(p256dh) > 0 and char_length(auth) > 0)
);
create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
drop policy if exists push_subscriptions_owner_select on public.push_subscriptions;
create policy push_subscriptions_owner_select on public.push_subscriptions for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists push_subscriptions_owner_insert on public.push_subscriptions;
create policy push_subscriptions_owner_insert on public.push_subscriptions for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists push_subscriptions_owner_update on public.push_subscriptions;
create policy push_subscriptions_owner_update on public.push_subscriptions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists push_subscriptions_owner_delete on public.push_subscriptions;
create policy push_subscriptions_owner_delete on public.push_subscriptions for delete to authenticated using ((select auth.uid()) = user_id);
create or replace function public.get_push_config()
returns table(vapid_public_key text, vapid_private_key text, vapid_subject text, webhook_secret text)
language sql stable security definer set search_path = ''
as $$
  select c.vapid_public_key, c.vapid_private_key, c.vapid_subject, c.webhook_secret
  from private.push_config c where c.singleton = true;
$$;
revoke all on function public.get_push_config() from public, anon, authenticated;
grant execute on function public.get_push_config() to service_role;
create or replace function private.dispatch_push_notification()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_secret text;
begin
  select c.webhook_secret into v_secret from private.push_config c where c.singleton = true;
  if v_secret is null then return new; end if;
  perform net.http_post(
    url := 'https://zwxnmnfoknfbzvptnpmv.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-dp-push-secret', v_secret),
    body := jsonb_build_object('notification_id', new.id)
  );
  return new;
end;
$$;
revoke all on function private.dispatch_push_notification() from public, anon, authenticated, service_role;
drop trigger if exists trg_notifications_dispatch_push on public.notifications;
create trigger trg_notifications_dispatch_push after insert on public.notifications
for each row execute function private.dispatch_push_notification();
