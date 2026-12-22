alter table public.reward_program_settings
 drop constraint if exists reward_program_settings_audience_mode_check;
alter table public.reward_program_settings
 add constraint reward_program_settings_audience_mode_check
 check (audience_mode = any (array[
  'all','all_users','all_professionals','all_patients',
  'active_professionals','active_patients','selected'
 ]::text[]));

alter table public.reward_program_settings
 drop constraint if exists reward_program_settings_loyalty_audience_mode_check;
alter table public.reward_program_settings
 add constraint reward_program_settings_loyalty_audience_mode_check
 check (loyalty_audience_mode = any (array[
  'all','all_users','all_professionals','all_patients',
  'active_professionals','active_patients','selected'
 ]::text[]));