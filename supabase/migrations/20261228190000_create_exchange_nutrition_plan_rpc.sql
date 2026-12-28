create or replace function public.create_exchange_nutrition_plan(p_patient_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
set row_security = off
as $function$
declare
  v_plan_id uuid;
begin
  if p_patient_id is null then
    raise exception 'patient_id is required' using errcode = '22023';
  end if;

  -- Reuse the existing authorization, entitlement and sequence logic.
  v_plan_id := public.create_nutrition_plan(p_patient_id);

  -- Mark the newly created record as exchange-based so the existing
  -- atomic save RPC can validate the plan type.
  update public.nutrition_plans
  set plan_name = coalesce(plan_name, 'الخطة') || ' - باستخدام البدائل',
      updated_at = pg_catalog.now()
  where id = v_plan_id
    and patient_id = p_patient_id;

  if not found then
    raise exception 'Exchange nutrition plan creation failed' using errcode = 'P0002';
  end if;

  return v_plan_id;
end;
$function$;

revoke all on function public.create_exchange_nutrition_plan(uuid) from public, anon;
grant execute on function public.create_exchange_nutrition_plan(uuid) to authenticated, service_role;
