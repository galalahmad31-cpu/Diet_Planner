alter table public.patients
  add column if not exists energy_stress_factor numeric not null default 1;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.patients'::regclass
      and conname = 'patients_energy_stress_factor_range_check'
  ) then
    alter table public.patients
      add constraint patients_energy_stress_factor_range_check
      check (energy_stress_factor > 0 and energy_stress_factor <= 5);
  end if;
end;
$$;

create or replace function public.approve_patient_energy_targets(p_patient_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set row_security = off
as $function$
declare
  v_uid uuid := auth.uid();
  v_equation text;
  v_gender text;
  v_age numeric;
  v_height numeric;
  v_weight numeric;
  v_activity numeric;
  v_stress numeric;
  v_bmr numeric;
  v_tdee numeric;
  v_adjustment numeric;
  v_calories numeric;
  v_protein_percent numeric;
  v_carb_percent numeric;
  v_fat_percent numeric;
  v_protein numeric;
  v_carb numeric;
  v_fat numeric;
  v_is_owner boolean;
  v_is_admin boolean;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  if p_patient_id is null or jsonb_typeof(coalesce(p_payload, 'null'::jsonb)) <> 'object' then
    raise exception 'invalid_energy_payload' using errcode = '22023';
  end if;

  v_is_owner := private.is_patient_workspace_owner(p_patient_id, v_uid);
  if not private.can_manage_patient_care(p_patient_id) then
    if private.is_patient_followup_expired(p_patient_id) then
      raise exception 'patient_followup_expired_read_only' using errcode = '42501';
    end if;
    raise exception 'patient_workspace_access_denied' using errcode = '42501';
  end if;

  select coalesce(pr.role = 'admin', false)
    into v_is_admin
  from public.profiles pr
  where pr.id = v_uid;

  if v_is_owner and not coalesce(v_is_admin, false)
     and not public.has_active_subscription(v_uid) then
    raise exception 'active_professional_subscription_required' using errcode = '42501';
  end if;

  select
    patient_row.gender,
    case
      when patient_row.birth_date is not null
        then extract(year from age(current_date, patient_row.birth_date))::numeric
      else patient_row.age
    end,
    patient_row.height
  into v_gender, v_age, v_height
  from public.patients as patient_row
  where patient_row.id = p_patient_id
  for update;

  if not found then
    raise exception 'patient_not_found' using errcode = 'P0002';
  end if;

  v_equation := p_payload->>'energy_equation';
  v_weight := nullif(p_payload->>'energy_weight_kg', '')::numeric;
  v_activity := nullif(p_payload->>'energy_activity_factor', '')::numeric;
  v_stress := nullif(p_payload->>'energy_stress_factor', '')::numeric;
  v_bmr := nullif(p_payload->>'energy_bmr', '')::numeric;
  v_tdee := nullif(p_payload->>'energy_tdee', '')::numeric;
  v_adjustment := coalesce(nullif(p_payload->>'energy_adjustment', '')::numeric, 0);
  v_calories := nullif(p_payload->>'energy_target_calories', '')::numeric;
  v_protein_percent := nullif(p_payload->>'energy_protein_percent', '')::numeric;
  v_carb_percent := nullif(p_payload->>'energy_carb_percent', '')::numeric;
  v_fat_percent := nullif(p_payload->>'energy_fat_percent', '')::numeric;
  v_protein := nullif(p_payload->>'energy_target_protein', '')::numeric;
  v_carb := nullif(p_payload->>'energy_target_carb', '')::numeric;
  v_fat := nullif(p_payload->>'energy_target_fat', '')::numeric;

  if v_equation not in ('mifflin', 'schofield')
     or v_gender not in ('male', 'female')
     or v_age is null or v_age < 0 or v_age > 120
     or v_weight is null or v_weight <= 0 or v_weight > 500
     or (v_height is not null and (v_height < 30 or v_height > 260))
     or (v_equation = 'mifflin' and v_height is null)
     or v_activity is null or v_activity <= 0 or v_activity > 3.5
     or v_stress is null or v_stress <= 0 or v_stress > 5
     or v_bmr is null or v_bmr <= 0
     or v_tdee is null or v_tdee <= 0
     or v_tdee <> round(v_bmr * v_activity * v_stress)
     or v_adjustment < -10000 or v_adjustment > 10000
     or v_calories is null or v_calories <= 0 or v_calories > 20000
     or v_protein_percent is null or v_protein_percent < 0 or v_protein_percent > 100
     or v_carb_percent is null or v_carb_percent < 0 or v_carb_percent > 100
     or v_fat_percent is null or v_fat_percent < 0 or v_fat_percent > 100
     or abs(v_protein_percent + v_carb_percent + v_fat_percent - 100) > 0.001
     or v_protein is null or v_protein < 0
     or v_carb is null or v_carb < 0
     or v_fat is null or v_fat < 0 then
    raise exception 'invalid_energy_values' using errcode = '22023';
  end if;

  update public.patients
  set energy_equation = v_equation,
      energy_gender = v_gender,
      energy_age = v_age,
      energy_height_cm = v_height,
      energy_weight_kg = v_weight,
      energy_activity_factor = v_activity,
      energy_stress_factor = v_stress,
      energy_bmr = v_bmr,
      energy_tdee = v_tdee,
      energy_adjustment = v_adjustment,
      energy_target_calories = v_calories,
      energy_protein_percent = v_protein_percent,
      energy_carb_percent = v_carb_percent,
      energy_fat_percent = v_fat_percent,
      energy_target_protein = v_protein,
      energy_target_carb = v_carb,
      energy_target_fat = v_fat,
      energy_approved_at = now()
  where id = p_patient_id
  returning jsonb_build_object(
    'patient_id', id,
    'energy_stress_factor', energy_stress_factor,
    'energy_target_calories', energy_target_calories,
    'energy_target_protein', energy_target_protein,
    'energy_target_carb', energy_target_carb,
    'energy_target_fat', energy_target_fat,
    'energy_approved_at', energy_approved_at
  ) into v_result;

  if v_result is null then
    raise exception 'patient_not_found' using errcode = 'P0002';
  end if;

  return v_result;
end;
$function$;
