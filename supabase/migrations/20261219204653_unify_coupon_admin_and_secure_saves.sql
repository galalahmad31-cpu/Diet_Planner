create or replace function public.admin_create_book_coupon(
  p_coupon jsonb,
  p_book_ids uuid[] default '{}'::uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_code text := upper(btrim(coalesce(p_coupon->>'code','')));
  v_title text := btrim(coalesce(p_coupon->>'title',''));
  v_type text := p_coupon->>'discount_type';
  v_value numeric := nullif(p_coupon->>'discount_value','')::numeric;
  v_start timestamptz := nullif(p_coupon->>'starts_at','')::timestamptz;
  v_end timestamptz := nullif(p_coupon->>'expires_at','')::timestamptz;
  v_limit integer := nullif(p_coupon->>'max_uses','')::integer;
  v_all boolean := coalesce((p_coupon->>'applies_to_all')::boolean,false);
  v_count integer;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'غير مصرح بإنشاء الكوبون.' using errcode='42501';
  end if;
  if v_code !~ '^[A-Z0-9_-]{3,40}$' or v_type is null or v_type not in ('percent','fixed','final_price')
     or v_value is null or v_value<=0 or (v_type='percent' and v_value>100) then
    raise exception 'بيانات الكوبون غير صحيحة.' using errcode='22023';
  end if;
  if v_end is not null and v_start is not null and v_end<=v_start then
    raise exception 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية.' using errcode='22023';
  end if;
  if v_limit is not null and v_limit<1 then raise exception 'حد الاستخدام غير صحيح.' using errcode='22023'; end if;
  if not v_all then
    select count(*)::integer into v_count from public.books
    where id=any(coalesce(p_book_ids,'{}'::uuid[])) and is_free=false;
    if coalesce(cardinality(p_book_ids),0)=0 or v_count<>(select count(distinct x) from unnest(p_book_ids) as x) then
      raise exception 'اختر كتبًا مدفوعة صالحة.' using errcode='22023';
    end if;
  end if;
  insert into public.book_coupons(code,title,discount_type,discount_value,starts_at,expires_at,max_uses,applies_to_all,is_active)
  values(v_code,v_title,v_type,v_value,v_start,v_end,v_limit,v_all,true)
  returning id into v_id;
  if not v_all then
    insert into public.book_coupon_books(coupon_id,book_id)
    select v_id,x from (select distinct unnest(p_book_ids) x) selected;
  end if;
  return v_id;
end;
$$;
revoke all on function public.admin_create_book_coupon(jsonb,uuid[]) from public,anon;
grant execute on function public.admin_create_book_coupon(jsonb,uuid[]) to authenticated;

create or replace function public.admin_save_subscription_coupon(
  p_coupon_id uuid,
  p_coupon jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_coupon public.subscription_coupons%rowtype;
  v_count integer := 0;
  v_code text := upper(btrim(coalesce(p_coupon->>'code','')));
  v_title text := btrim(coalesce(p_coupon->>'title',''));
  v_type text := p_coupon->>'discount_type';
  v_value numeric := nullif(p_coupon->>'discount_value','')::numeric;
  v_start timestamptz := nullif(p_coupon->>'starts_at','')::timestamptz;
  v_end timestamptz := nullif(p_coupon->>'expires_at','')::timestamptz;
  v_limit integer := nullif(p_coupon->>'max_uses','')::integer;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'غير مصرح بإدارة الكوبون.' using errcode='42501';
  end if;
  if p_coupon is null or v_code !~ '^[A-Z0-9_-]{3,40}$'
     or v_type is null or v_type not in ('percent','fixed','final_price') or v_value is null or v_value<=0
     or (v_type='percent' and v_value>100) then
    raise exception 'بيانات الكوبون غير صحيحة.' using errcode='22023';
  end if;
  if v_end is not null and v_start is not null and v_end<=v_start then
    raise exception 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية.' using errcode='22023';
  end if;
  if v_limit is not null and v_limit<1 then raise exception 'حد الاستخدام غير صحيح.' using errcode='22023'; end if;

  if p_coupon_id is null then
    insert into public.subscription_coupons(code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active)
    values(v_code,v_title,v_type,v_value,v_start,v_end,v_limit,true);
    return 0;
  end if;

  select * into v_coupon from public.subscription_coupons where id=p_coupon_id for update;
  if not found then raise exception 'الكوبون غير موجود.' using errcode='P0002'; end if;
  select count(*)::integer into v_count from public.subscription_coupon_uses where coupon_id=p_coupon_id;

  if v_count>0 and (
    v_code is distinct from v_coupon.code or v_type is distinct from v_coupon.discount_type
    or v_value is distinct from v_coupon.discount_value
  ) then
    raise exception 'تم استخدام الكوبون؛ لا يمكن تغيير الكود أو نوع/قيمة الخصم.' using errcode='55000';
  end if;
  if v_limit is not null and v_limit<v_count then
    raise exception 'الحد الأقصى أقل من عدد مرات الاستخدام المسجلة.' using errcode='22023';
  end if;
  update public.subscription_coupons
  set code=v_code,title=v_title,discount_type=v_type,discount_value=v_value,
      starts_at=v_start,expires_at=v_end,max_uses=v_limit,updated_at=now()
  where id=p_coupon_id;
  return v_count;
end;
$function$;
revoke all on function public.admin_save_subscription_coupon(uuid,jsonb) from public,anon;
grant execute on function public.admin_save_subscription_coupon(uuid,jsonb) to authenticated;
