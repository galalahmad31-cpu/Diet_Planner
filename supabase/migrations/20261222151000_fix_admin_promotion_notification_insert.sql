-- Keep the shared dispatcher projection aligned with its six insert columns.
create or replace function private.dispatch_promotion_notifications(
 p_event_type text,p_source_key text,p_title text,p_body text,p_recipient_ids uuid[]
) returns integer language plpgsql security definer set search_path=''
as $$
declare v_count integer:=0;
begin
 if p_event_type not in ('promotion_offer','referral_program_enabled','loyalty_program_enabled')
   or nullif(p_source_key,'') is null or nullif(p_title,'') is null
   or p_recipient_ids is null or cardinality(p_recipient_ids)=0 then return 0; end if;
 insert into public.notifications(recipient_id,actor_id,event_type,title,body,source_key)
 select distinct p.id,null::uuid,p_event_type,p_title,coalesce(p_body,''),p_source_key
 from public.profiles p where p.id=any(p_recipient_ids) and p.account_type='professional'
 on conflict(recipient_id,source_key) do nothing;
 get diagnostics v_count=row_count;
 return v_count;
end;
$$;
revoke all on function private.dispatch_promotion_notifications(text,text,text,text,uuid[]) from public,anon,authenticated;
grant execute on function private.dispatch_promotion_notifications(text,text,text,text,uuid[]) to postgres;