
drop policy if exists book_coupon_uses_owner_or_admin_read on public.book_coupon_uses;
create policy book_coupon_uses_owner_read on public.book_coupon_uses for select to authenticated using(user_id=(select auth.uid()));
create policy book_coupon_uses_admin_all on public.book_coupon_uses for all to authenticated
 using((select public.is_admin())) with check((select public.is_admin()));
grant select,update on public.book_coupon_uses to authenticated;
