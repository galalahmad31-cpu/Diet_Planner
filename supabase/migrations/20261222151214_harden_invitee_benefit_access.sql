drop policy if exists referral_invitee_benefits_select_owner_or_admin on public.referral_invitee_benefits;
create policy referral_invitee_benefits_select_owner_or_admin
on public.referral_invitee_benefits for select to authenticated
using (referred_user_id=(select auth.uid()) or (select public.is_admin()));
revoke all on function public.mark_referral_invitee_benefit_redeemed() from public,anon,authenticated;