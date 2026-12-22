create or replace function public.save_my_push_subscription(
 p_endpoint text,
 p_p256dh text,
 p_auth text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_user_id uuid := auth.uid();
begin
 if v_user_id is null then
  raise exception 'Authentication required' using errcode='28000';
 end if;
 if nullif(trim(p_endpoint),'') is null
   or nullif(trim(p_p256dh),'') is null
   or nullif(trim(p_auth),'') is null then
  raise exception 'Incomplete push subscription' using errcode='22023';
 end if;

 insert into public.push_subscriptions(user_id,endpoint,p256dh,auth,updated_at)
 values(v_user_id,p_endpoint,p_p256dh,p_auth,now())
 on conflict(endpoint) do update
 set user_id=excluded.user_id,
     p256dh=excluded.p256dh,
     auth=excluded.auth,
     updated_at=now();
end;
$$;

revoke all on function public.save_my_push_subscription(text,text,text) from public,anon;
grant execute on function public.save_my_push_subscription(text,text,text) to authenticated;
