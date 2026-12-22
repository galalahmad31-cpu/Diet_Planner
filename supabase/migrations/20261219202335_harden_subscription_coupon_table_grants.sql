-- Remove inherited PUBLIC/anon table grants; RLS remains the row-level gate for authenticated admins and owners.
revoke all on table public.subscription_coupons from public, anon, authenticated;
revoke all on table public.subscription_coupon_uses from public, anon, authenticated;
grant select, insert, update, delete on table public.subscription_coupons to authenticated;
grant select on table public.subscription_coupon_uses to authenticated;
