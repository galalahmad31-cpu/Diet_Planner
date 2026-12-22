-- Serialize coupon preview with administrative edits so a concurrent preview cannot
-- calculate a discount from stale terms while an edit is being committed.
create or replace function public.preview_book_coupon(p_book_id uuid,p_code text)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
 v_user uuid:=auth.uid(); v_book record; v_coupon record; v_use record;
 v_original numeric(12,2); v_discount numeric(12,2); v_final numeric(12,2); v_used integer; v_has_use boolean:=false;
begin
 if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
 select b.id,b.price,b.is_free,b.status into v_book from public.books b where b.id=p_book_id;
 if not found or v_book.status<>'published' or v_book.is_free then raise exception 'book_not_eligible' using errcode='22023'; end if;
 select c.* into v_coupon from public.book_coupons c where upper(c.code)=upper(btrim(p_code)) limit 1 for update;
 if not found or not v_coupon.is_active or (v_coupon.starts_at is not null and now()<v_coupon.starts_at)
  or (v_coupon.expires_at is not null and now()>v_coupon.expires_at) then raise exception 'coupon_invalid_or_expired' using errcode='22023'; end if;
 if not v_coupon.applies_to_all and not exists(select 1 from public.book_coupon_books cb where cb.coupon_id=v_coupon.id and cb.book_id=p_book_id)
 then raise exception 'coupon_not_applicable_to_book' using errcode='22023'; end if;
 select u.* into v_use from public.book_coupon_uses u where u.coupon_id=v_coupon.id and u.user_id=v_user and u.book_id=p_book_id;
 v_has_use:=found;
 if v_has_use and v_use.submitted_at is not null and v_use.state<>'rejected' then raise exception 'coupon_already_submitted' using errcode='23505'; end if;
 if v_has_use and v_use.submitted_at is not null and v_use.state='rejected' then
  return jsonb_build_object('coupon_id',v_coupon.id,'code',v_use.code_snapshot,'original_amount',v_use.original_amount,
   'discount_amount',v_use.discount_amount,'final_amount',v_use.final_amount,'title',v_coupon.title);
 end if;
 select count(*)::integer into v_used from public.book_coupon_uses u where u.coupon_id=v_coupon.id and u.submitted_at is not null;
 if v_coupon.max_uses is not null and v_used>=v_coupon.max_uses then raise exception 'coupon_usage_limit_reached' using errcode='22023'; end if;
 v_original:=v_book.price;
 v_discount:=case v_coupon.discount_type when 'percent' then round(v_original*v_coupon.discount_value/100,2)
  when 'fixed' then least(v_original,v_coupon.discount_value)
  when 'final_price' then greatest(0,v_original-least(v_original,v_coupon.discount_value)) end;
 v_final:=greatest(0.01,v_original-v_discount); v_discount:=v_original-v_final;
 insert into public.book_coupon_uses(coupon_id,user_id,book_id,code_snapshot,original_amount,discount_amount,final_amount,state,applied_at,updated_at)
 values(v_coupon.id,v_user,p_book_id,upper(btrim(p_code)),v_original,v_discount,v_final,'applied_not_submitted',now(),now())
 on conflict(coupon_id,user_id,book_id) do update set code_snapshot=excluded.code_snapshot,original_amount=excluded.original_amount,
 discount_amount=excluded.discount_amount,final_amount=excluded.final_amount,state='applied_not_submitted',applied_at=now(),updated_at=now()
 where public.book_coupon_uses.submitted_at is null;
 return jsonb_build_object('coupon_id',v_coupon.id,'code',upper(btrim(p_code)),'original_amount',v_original,
  'discount_amount',v_discount,'final_amount',v_final,'title',v_coupon.title);
end;$function$;
