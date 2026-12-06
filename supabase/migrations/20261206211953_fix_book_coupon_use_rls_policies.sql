drop policy if exists book_coupon_uses_admin_all on public.book_coupon_uses;
drop policy if exists book_coupon_uses_owner_read on public.book_coupon_uses;
drop policy if exists book_coupon_uses_owner_or_admin_read on public.book_coupon_uses;
create policy book_coupon_uses_owner_or_admin_read on public.book_coupon_uses for select to authenticated
using(user_id=(select auth.uid()) or (select public.is_admin()));
revoke update,insert,delete on public.book_coupon_uses from authenticated;
grant select on public.book_coupon_uses to authenticated;
