alter table public.weight_logs
  drop constraint if exists weight_logs_length_height_range_check,
  drop constraint if exists weight_logs_head_circumference_range_check;

alter table public.weight_logs
  add constraint weight_logs_length_height_range_check
    check (length_height_cm is null or length_height_cm between 38 and 150),
  add constraint weight_logs_head_circumference_range_check
    check (head_circumference_cm is null or head_circumference_cm between 25 and 64);

comment on column public.weight_logs.length_height_cm is
  'Pediatric length or height in centimeters; WHO 2006 accepted range 38–150 cm.';
comment on column public.weight_logs.head_circumference_cm is
  'Pediatric head circumference in centimeters; WHO 2006 accepted range 25–64 cm.';
