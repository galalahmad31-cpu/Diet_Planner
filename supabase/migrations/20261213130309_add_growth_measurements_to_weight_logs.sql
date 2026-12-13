alter table public.weight_logs
  add column if not exists length_height_cm numeric(5,1),
  add column if not exists measurement_position text,
  add column if not exists head_circumference_cm numeric(5,1);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.weight_logs'::regclass
      and conname = 'weight_logs_length_height_range_check'
  ) then
    alter table public.weight_logs
      add constraint weight_logs_length_height_range_check
      check (length_height_cm is null or length_height_cm between 30 and 130);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.weight_logs'::regclass
      and conname = 'weight_logs_head_circumference_range_check'
  ) then
    alter table public.weight_logs
      add constraint weight_logs_head_circumference_range_check
      check (head_circumference_cm is null or head_circumference_cm between 20 and 65);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.weight_logs'::regclass
      and conname = 'weight_logs_measurement_position_check'
  ) then
    alter table public.weight_logs
      add constraint weight_logs_measurement_position_check
      check (
        (length_height_cm is null and measurement_position is null)
        or
        (length_height_cm is not null and measurement_position in ('recumbent', 'standing'))
      );
  end if;
end
$$;

comment on column public.weight_logs.length_height_cm is
  'Pediatric recumbent length or standing height in centimeters; interpretation is determined by measurement_position.';
comment on column public.weight_logs.measurement_position is
  'Position used for the length/height measurement: recumbent or standing.';
comment on column public.weight_logs.head_circumference_cm is
  'Head circumference in centimeters for pediatric growth monitoring.';
