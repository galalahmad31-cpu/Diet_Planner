
create or replace function public.review_book_order(p_order_id uuid,p_status text)
returns void language plpgsql security definer set search_path=''
as $function$
declare v_order record; v_user uuid:=auth.uid();
begin
 if v_user is null or not public.is_admin() then raise exception 'admin_required' using errcode='42501'; end if;
 if p_status not in('approved','rejected') then raise exception 'invalid_review_status' using errcode='22023'; end if;
 select o.* into v_order from public.book_orders o where o.id=p_order_id for update;
 if not found or v_order.status<>'pending' then raise exception 'order_not_pending' using errcode='22023'; end if;
 if p_status='approved' and not exists(select 1 from public.book_delivery_links l where l.book_id=v_order.book_id) then
  raise exception 'delivery_link_not_configured' using errcode='22023';
 end if;
 update public.book_orders set status=p_status,reviewed_by=v_user,reviewed_at=now() where id=p_order_id;
 if v_order.coupon_use_id is not null then
  update public.book_coupon_uses set state=p_status,updated_at=now() where id=v_order.coupon_use_id;
 end if;
end;$function$;
revoke all on function public.review_book_order(uuid,text) from public,anon;
grant execute on function public.review_book_order(uuid,text) to authenticated;
