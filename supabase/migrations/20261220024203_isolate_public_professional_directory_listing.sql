begin;

create or replace function private.list_public_professional_directory(
  p_limit integer default 20,
  p_offset integer default 0,
  p_profile_id uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  with eligible as (
    select d.user_id,d.display_name,d.professional_title,d.bio,d.specialties,d.city,d.governorate,
      d.experience_years,d.service_modes
    from public.professional_directory_profiles d
    where d.listing_status='published'
      and d.is_verified
      and private.professional_has_active_subscription(d.user_id)
      and (p_profile_id is null or d.user_id=p_profile_id)
  ), page_rows as (
    select * from eligible
    order by governorate,display_name,user_id
    limit least(greatest(coalesce(p_limit,20),1),50)
    offset greatest(coalesce(p_offset,0),0)
  )
  select jsonb_build_object(
    'total',(select count(*) from eligible),
    'profiles',coalesce((select jsonb_agg(to_jsonb(page_rows) order by page_rows.governorate,page_rows.display_name,page_rows.user_id) from page_rows),'[]'::jsonb)
  );
$function$;

revoke all on function private.list_public_professional_directory(integer,integer,uuid) from public,anon,authenticated;
grant usage on schema private to anon,authenticated;
grant execute on function private.list_public_professional_directory(integer,integer,uuid) to anon,authenticated;

create or replace function public.list_public_professional_directory(
  p_limit integer default 20,
  p_offset integer default 0,
  p_profile_id uuid default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.list_public_professional_directory(p_limit,p_offset,p_profile_id);
$function$;

revoke all on function public.list_public_professional_directory(integer,integer,uuid) from public;
grant execute on function public.list_public_professional_directory(integer,integer,uuid) to anon,authenticated;

commit;