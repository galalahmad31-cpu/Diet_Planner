begin;
alter table public.professional_directory_profiles drop column if exists photo_url;
revoke insert (display_name,professional_title,bio,specialties,city,governorate,experience_years,service_modes,languages,photo_url)
  on public.professional_directory_profiles from authenticated;
revoke update (display_name,professional_title,bio,specialties,city,governorate,experience_years,service_modes,languages,photo_url)
  on public.professional_directory_profiles from authenticated;
grant insert (display_name,professional_title,bio,specialties,city,governorate,experience_years,service_modes,languages)
  on public.professional_directory_profiles to authenticated;
grant update (display_name,professional_title,bio,specialties,city,governorate,experience_years,service_modes,languages)
  on public.professional_directory_profiles to authenticated;
commit;