begin;

create or replace function private.professional_has_active_subscription(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and p.account_type = 'professional'
      and exists (
        select 1
        from public.subscriptions s
        where s.user_id = p_user_id
          and s.status = 'paid'
          and s.start_date <= current_date
          and s.expiry_date >= current_date
      )
  );
$function$;

drop policy if exists professional_directory_authenticated_read on public.professional_directory_profiles;
create policy professional_directory_authenticated_read
on public.professional_directory_profiles
for select
to authenticated
using (
  (
    listing_status = 'published'
    and is_verified
    and (select private.professional_has_active_subscription(user_id))
  )
  or user_id = (select auth.uid())
);

create or replace function private.admin_professional_directory_review(
  p_status text default 'pending_review',
  p_search text default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_status text := coalesce(nullif(btrim(p_status), ''), 'pending_review');
  v_search text := nullif(btrim(p_search), '');
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'admin_required'; end if;
  if v_status not in ('pending_review', 'published', 'suspended', 'all') then raise exception 'invalid_review_status'; end if;

  with filtered as (
    select d.user_id,d.display_name,d.professional_title,d.bio,d.specialties,d.city,d.governorate,
      d.experience_years,d.service_modes,d.photo_url,d.submitted_at,d.listing_status,d.moderation_note
    from public.professional_directory_profiles d
    where d.listing_status in ('pending_review','published','suspended')
      and (v_status='all' or d.listing_status=v_status)
      and (v_search is null or lower(concat_ws(' ',d.display_name,d.professional_title,d.city,d.governorate)) like '%'||lower(v_search)||'%')
  ), page_rows as (
    select * from filtered order by submitted_at desc nulls last,user_id limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'counts',jsonb_build_object(
      'pending_review',(select count(*) from public.professional_directory_profiles where listing_status='pending_review'),
      'published',(select count(*) from public.professional_directory_profiles where listing_status='published'),
      'suspended',(select count(*) from public.professional_directory_profiles where listing_status='suspended')
    ),
    'total',(select count(*) from filtered),
    'profiles',coalesce((select jsonb_agg(to_jsonb(page_rows) order by page_rows.submitted_at desc nulls last,page_rows.user_id) from page_rows),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;

revoke all on function private.admin_professional_directory_review(text,text,integer,integer) from public,anon,authenticated;
grant usage on schema private to authenticated;
grant execute on function private.admin_professional_directory_review(text,text,integer,integer) to authenticated;

create or replace function public.admin_professional_directory_review(
  p_status text default 'pending_review',
  p_search text default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.admin_professional_directory_review(p_status,p_search,p_limit,p_offset);
$function$;

revoke all on function public.admin_professional_directory_review(text,text,integer,integer) from public,anon;
grant execute on function public.admin_professional_directory_review(text,text,integer,integer) to authenticated;

commit;