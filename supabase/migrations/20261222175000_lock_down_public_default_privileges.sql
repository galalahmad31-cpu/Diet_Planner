begin;

-- Fail closed for future objects created by either role used for project migrations.
-- New public tables must receive explicit grants after their RLS policies are defined.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role supabase_admin in schema public
  revoke all on tables from anon, authenticated;

-- New RPCs must receive explicit EXECUTE grants; do not inherit PostgreSQL's
-- default PUBLIC execution or Supabase's broad anon/authenticated defaults.
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;
alter default privileges for role supabase_admin in schema public
  revoke execute on functions from public, anon, authenticated;

-- Sequences are not part of the public client API by default.
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role supabase_admin in schema public
  revoke all on sequences from anon, authenticated;

-- These business, coupon, and referral tables are accessed through authenticated
-- policies and guarded RPCs. Anonymous direct table access is never required.
revoke all privileges on table
  public.book_coupon_books,
  public.book_coupon_uses,
  public.book_coupons,
  public.coupon_audience_rules,
  public.referral_attributions,
  public.referral_codes,
  public.referral_invitee_benefits,
  public.referral_invitee_reward_rules,
  public.reward_ledger,
  public.reward_program_settings,
  public.reward_rules,
  public.reward_subscription_events
from anon;

commit;
