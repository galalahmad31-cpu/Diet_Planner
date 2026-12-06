
create or replace function public.preview_book_coupon(p_book_id uuid,p_code text)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_user uuid:=auth.uid();v_book record;v_coupon record;v_use record;v_original numeric(12,2);v_discount numeric(12,2);v_final numeric(12,2);v_used integer;v_has_use boolean:=false;
begin
 if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
 select b.id,b.price,b.is_free,b.status into v_book from public.books b where b.id=p_book_id;
 if not found or v_book.status<>'published' or v_book.is_free then raise exception 'book_not_eligible' using errcode='22023'; end if;
 select c.* into v_coupon from public.book_coupons c where upper(c.code)=upper(btrim(p_code)) limit 1;
 if not found then raise exception 'coupon_invalid_or_expired' using errcode='22023'; end if;
 select u.* into v_use from public.book_coupon_uses u where u.coupon_id=v_coupon.id and u.user_id=v_user and u.book_id=p_book_id;
 v_has_use:=found;
 if v_has_use and v_use.submitted_at is not null and v_use.state='rejected' then
  return jsonb_build_object('coupon_id',v_coupon.id,'code',v_use.code_snapshot,'original_amount',v_use.original_amount,'discount_amount',v_use.discount_amount,'final_amount',v_use.final_amount,'title',v_coupon.title);
 end if;
 if not v_coupon.is_active or (v_coupon.starts_at is not null and now()<v_coupon.starts_at) or (v_coupon.expires_at is not null and now()>v_coupon.expires_at) then raise exception 'coupon_invalid_or_expired' using errcode='22023'; end if;
 if not v_coupon.applies_to_all and not exists(select 1 from public.book_coupon_books cb where cb.coupon_id=v_coupon.id and cb.book_id=p_book_id) then raise exception 'coupon_not_applicable_to_book' using errcode='22023'; end if;
 if v_has_use and v_use.submitted_at is not null then raise exception 'coupon_already_submitted' using errcode='23505'; end if;
 select count(*)::integer into v_used from public.book_coupon_uses u where u.coupon_id=v_coupon.id and u.submitted_at is not null;
 if v_coupon.max_uses is not null and v_used>=v_coupon.max_uses then raise exception 'coupon_usage_limit_reached' using errcode='22023'; end if;
 v_original:=v_book.price;
 v_discount:=case v_coupon.discount_type when 'percent' then round(v_original*v_coupon.discount_value/100,2) when 'fixed' then least(v_original,v_coupon.discount_value) when 'final_price' then greatest(0,v_original-least(v_original,v_coupon.discount_value)) end;
 v_final:=greatest(0.01,v_original-v_discount);v_discount:=v_original-v_final;
 insert into public.book_coupon_uses(coupon_id,user_id,book_id,code_snapshot,original_amount,discount_amount,final_amount,state,applied_at,updated_at)
 values(v_coupon.id,v_user,p_book_id,upper(btrim(p_code)),v_original,v_discount,v_final,'applied_not_submitted',now(),now())
 on conflict(coupon_id,user_id,book_id) do update set code_snapshot=excluded.code_snapshot,original_amount=excluded.original_amount,discount_amount=excluded.discount_amount,final_amount=excluded.final_amount,state='applied_not_submitted',applied_at=now(),updated_at=now()
 where public.book_coupon_uses.submitted_at is null;
 return jsonb_build_object('coupon_id',v_coupon.id,'code',upper(btrim(p_code)),'original_amount',v_original,'discount_amount',v_discount,'final_amount',v_final,'title',v_coupon.title);
end;$function$;
create or replace function public.submit_book_coupon_order(p_book_id uuid,p_code text,p_payment_proof_path text)
returns uuid language plpgsql security definer set search_path=''
as $function$
declare v_user uuid:=auth.uid();v_book record;v_coupon record;v_use record;v_order record;v_used integer;v_original numeric(12,2);v_discount numeric(12,2);v_final numeric(12,2);v_existing_rejected boolean:=false;v_resubmitting boolean:=false;
begin
 if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_payment_proof_path is null or p_payment_proof_path !~ ('^'||v_user::text||'/') then raise exception 'invalid_payment_proof_path' using errcode='22023'; end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='book-payment-proofs' and o.name=p_payment_proof_path and o.owner_id=v_user::text) then raise exception 'payment_proof_not_owned' using errcode='42501'; end if;
 select b.id,b.price,b.is_free,b.status into v_book from public.books b where b.id=p_book_id;
 if not found or v_book.status<>'published' or v_book.is_free then raise exception 'book_not_eligible' using errcode='22023'; end if;
 select o.* into v_order from public.book_orders o where o.book_id=p_book_id and o.user_id=v_user order by o.created_at desc limit 1 for update;
 if found then if v_order.status in('pending','approved') then raise exception 'active_order_exists' using errcode='23505'; end if;v_existing_rejected:=v_order.status='rejected';end if;
 select c.* into v_coupon from public.book_coupons c where upper(c.code)=upper(btrim(p_code)) for update;
 if not found then raise exception 'coupon_invalid_or_expired' using errcode='22023'; end if;
 select u.* into v_use from public.book_coupon_uses u where u.coupon_id=v_coupon.id and u.user_id=v_user and u.book_id=p_book_id for update;
 if not found then raise exception 'apply_coupon_before_submit' using errcode='22023'; end if;
 v_resubmitting:=v_existing_rejected and v_use.submitted_at is not null and v_use.state='rejected' and v_order.coupon_id=v_coupon.id;
 if v_existing_rejected and not v_resubmitting then raise exception 'use_original_coupon_for_resubmission' using errcode='22023'; end if;
 if not v_resubmitting then
  if not v_coupon.is_active or (v_coupon.starts_at is not null and now()<v_coupon.starts_at) or (v_coupon.expires_at is not null and now()>v_coupon.expires_at) then raise exception 'coupon_invalid_or_expired' using errcode='22023'; end if;
  if not v_coupon.applies_to_all and not exists(select 1 from public.book_coupon_books cb where cb.coupon_id=v_coupon.id and cb.book_id=p_book_id) then raise exception 'coupon_not_applicable_to_book' using errcode='22023'; end if;
  if v_use.submitted_at is not null then raise exception 'coupon_already_submitted' using errcode='23505'; end if;
  if v_use.original_amount<>v_book.price then raise exception 'book_price_changed_reapply_coupon' using errcode='22023'; end if;
  select count(*)::integer into v_used from public.book_coupon_uses u where u.coupon_id=v_coupon.id and u.submitted_at is not null;
  if v_coupon.max_uses is not null and v_used>=v_coupon.max_uses then raise exception 'coupon_usage_limit_reached' using errcode='22023'; end if;
 end if;
 v_original:=v_use.original_amount;v_discount:=v_use.discount_amount;v_final:=v_use.final_amount;
 if v_resubmitting then
  update public.book_orders set amount=v_final,original_amount=v_original,discount_amount=v_discount,coupon_id=v_coupon.id,coupon_code_snapshot=v_use.code_snapshot,coupon_use_id=v_use.id,payment_proof_path=p_payment_proof_path,status='pending',admin_note='',reviewed_by=null,reviewed_at=null where id=v_order.id returning id into v_order.id;
 else
  insert into public.book_orders(user_id,book_id,amount,original_amount,discount_amount,coupon_id,coupon_code_snapshot,coupon_use_id,payment_proof_path,status) values(v_user,p_book_id,v_final,v_original,v_discount,v_coupon.id,v_use.code_snapshot,v_use.id,p_payment_proof_path,'pending') returning id into v_order.id;
 end if;
 update public.book_coupon_uses set order_id=v_order.id,state='submitted',submitted_at=coalesce(submitted_at,now()),updated_at=now() where id=v_use.id;
 return v_order.id;
end;$function$;
