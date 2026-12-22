create or replace function public.admin_update_book_coupon(
  p_coupon_id uuid,
  p_coupon jsonb,
  p_book_ids uuid[] default '{}'::uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_coupon public.book_coupons%rowtype;
  v_usage_count integer;
  v_book_count integer;
  v_code text;
  v_title text;
  v_type text;
  v_value numeric;
  v_starts_at timestamptz;
  v_expires_at timestamptz;
  v_max_uses integer;
  v_applies_to_all boolean;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'غير مصرح بتعديل الكوبون.' using errcode = '42501';
  end if;
  if p_coupon_id is null or p_coupon is null then
    raise exception 'بيانات الكوبون غير مكتملة.' using errcode = '22023';
  end if;

  select * into v_coupon from public.book_coupons where id = p_coupon_id for update;
  if not found then raise exception 'الكوبون غير موجود.' using errcode = 'P0002'; end if;

  select count(*)::integer into v_usage_count
  from public.book_coupon_uses where coupon_id = p_coupon_id;

  v_code := upper(btrim(coalesce(p_coupon->>'code', v_coupon.code)));
  v_title := btrim(coalesce(p_coupon->>'title', v_coupon.title));
  v_type := coalesce(p_coupon->>'discount_type', v_coupon.discount_type);
  v_value := coalesce(nullif(p_coupon->>'discount_value', '')::numeric, v_coupon.discount_value);
  v_starts_at := nullif(p_coupon->>'starts_at', '')::timestamptz;
  v_expires_at := nullif(p_coupon->>'expires_at', '')::timestamptz;
  v_max_uses := nullif(p_coupon->>'max_uses', '')::integer;
  v_applies_to_all := coalesce((p_coupon->>'applies_to_all')::boolean, v_coupon.applies_to_all);

  if v_code !~ '^[A-Z0-9_-]{3,40}$' then raise exception 'صيغة كود الخصم غير صحيحة.' using errcode = '22023'; end if;
  if v_type not in ('percent', 'fixed', 'final_price') or v_value <= 0 or (v_type = 'percent' and v_value > 100) then
    raise exception 'نوع أو قيمة الخصم غير صحيحة.' using errcode = '22023';
  end if;
  if v_expires_at is not null and v_starts_at is not null and v_expires_at <= v_starts_at then
    raise exception 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية.' using errcode = '22023';
  end if;
  if v_max_uses is not null and v_max_uses < 1 then raise exception 'الحد الأقصى للاستخدام يجب أن يكون عددًا موجبًا.' using errcode = '22023'; end if;

  if v_usage_count > 0 and (
    v_code is distinct from v_coupon.code
    or v_type is distinct from v_coupon.discount_type
    or v_value is distinct from v_coupon.discount_value
    or v_applies_to_all is distinct from v_coupon.applies_to_all
  ) then
    raise exception 'تم استخدام هذا الكوبون؛ لا يمكن تغيير الكود أو نوع/قيمة الخصم أو نطاق الكتب حتى لا تتغير شروط الاستخدامات السابقة.' using errcode = '55000';
  end if;
  if v_max_uses is not null and v_max_uses < v_usage_count then
    raise exception 'الحد الأقصى الجديد أقل من عدد مرات الاستخدام المسجلة (%).', v_usage_count using errcode = '22023';
  end if;

  if v_usage_count = 0 and not v_applies_to_all then
    select count(*)::integer into v_book_count
    from public.books where id = any(coalesce(p_book_ids, '{}'::uuid[])) and is_free = false;
    if coalesce(cardinality(p_book_ids), 0) = 0
       or v_book_count <> (select count(distinct x) from unnest(p_book_ids) as x) then
      raise exception 'اختر كتابًا مدفوعًا واحدًا على الأقل.' using errcode = '22023';
    end if;
  end if;

  if v_usage_count > 0 then
    update public.book_coupons
    set title=v_title, starts_at=v_starts_at, expires_at=v_expires_at, max_uses=v_max_uses, updated_at=now()
    where id=p_coupon_id;
  else
    update public.book_coupons
    set code=v_code, title=v_title, discount_type=v_type, discount_value=v_value,
        starts_at=v_starts_at, expires_at=v_expires_at, max_uses=v_max_uses,
        applies_to_all=v_applies_to_all, updated_at=now()
    where id=p_coupon_id;
    delete from public.book_coupon_books where coupon_id=p_coupon_id;
    if not v_applies_to_all then
      insert into public.book_coupon_books(coupon_id,book_id)
      select p_coupon_id, selected_books.book_id
      from (select distinct unnest(p_book_ids) as book_id) selected_books;
    end if;
  end if;
  return v_usage_count;
end;
$$;

revoke all on function public.admin_update_book_coupon(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.admin_update_book_coupon(uuid, jsonb, uuid[]) to authenticated;
