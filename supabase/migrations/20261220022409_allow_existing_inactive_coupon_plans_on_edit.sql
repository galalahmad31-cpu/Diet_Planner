CREATE OR REPLACE FUNCTION public.admin_save_subscription_coupon(p_coupon_id uuid, p_coupon jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_all boolean := coalesce((p_coupon->>'applies_to_all')::boolean,true);
  v_plan_ids uuid[] := array(select value::uuid from jsonb_array_elements_text(coalesce(p_coupon->'plan_ids','[]'::jsonb)) as x(value));
  v_valid_count integer := 0;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'غير مصرح بإدارة الكوبون.' using errcode='42501'; end if;
  if p_coupon is null or v_code !~ '^[A-Z0-9_-]{3,40}$' or v_type is null or v_type not in ('percent','fixed','final_price') or v_value is null or v_value<=0 or (v_type='percent' and v_value>100) then raise exception 'بيانات الكوبون غير صحيحة.' using errcode='22023'; end if;
  if v_end is not null and v_start is not null and v_end<=v_start then raise exception 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية.' using errcode='22023'; end if;
  if v_limit is not null and v_limit<1 then raise exception 'حد الاستخدام غير صحيح.' using errcode='22023'; end if;
  if v_all and coalesce(cardinality(v_plan_ids),0)>0 then
    raise exception 'لا ترسل باقات محددة عند اختيار جميع الباقات.' using errcode='22023';
  end if;
  if not v_all then
    select count(*)::integer into v_valid_count from public.subscription_plans p
    where p.id=any(v_plan_ids) and p.is_free_trial=false and p.price>0
      and (p.is_active=true or exists (select 1 from public.subscription_coupon_plans cp where cp.coupon_id=p_coupon_id and cp.plan_id=p.id));
    if coalesce(cardinality(v_plan_ids),0)=0 or v_valid_count<>(select count(distinct x) from unnest(v_plan_ids) as ids(x)) then
      raise exception 'اختر باقة مدفوعة ونشطة وصالحة.' using errcode='22023';
    end if;
  end if;
  if p_coupon_id is null then
    insert into public.subscription_coupons(code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,applies_to_all)
    values(v_code,v_title,v_type,v_value,v_start,v_end,v_limit,true,v_all) returning id into p_coupon_id;
  else
    select * into v_coupon from public.subscription_coupons where id=p_coupon_id for update;
    if not found then raise exception 'الكوبون غير موجود.' using errcode='P0002'; end if;
    select count(*)::integer into v_count from public.subscription_coupon_uses where coupon_id=p_coupon_id;
    if v_count>0 and (
      v_code is distinct from v_coupon.code
      or v_type is distinct from v_coupon.discount_type
      or v_value is distinct from v_coupon.discount_value
      or v_all is distinct from v_coupon.applies_to_all
      or exists (
        select 1 from public.subscription_coupon_plans cp
        where cp.coupon_id=p_coupon_id and not cp.plan_id=any(v_plan_ids)
      )
      or exists (
        select 1 from unnest(v_plan_ids) as requested(plan_id)
        where not exists (
          select 1 from public.subscription_coupon_plans cp
          where cp.coupon_id=p_coupon_id and cp.plan_id=requested.plan_id
        )
      )
    ) then
      raise exception 'تم استخدام الكوبون؛ لا يمكن تغيير الكود أو نوع/قيمة الخصم أو نطاق الباقات.' using errcode='55000';
    end if;
    if v_limit is not null and v_limit<v_count then raise exception 'الحد الأقصى أقل من عدد مرات الاستخدام المسجلة.' using errcode='22023'; end if;
    update public.subscription_coupons set code=v_code,title=v_title,discount_type=v_type,discount_value=v_value,starts_at=v_start,expires_at=v_end,max_uses=v_limit,applies_to_all=v_all,updated_at=now() where id=p_coupon_id;
    delete from public.subscription_coupon_plans where coupon_id=p_coupon_id;
  end if;
  if not v_all then
    insert into public.subscription_coupon_plans(coupon_id,plan_id) select p_coupon_id,x from (select distinct unnest(v_plan_ids) as x) selected;
  end if;
  return v_count;
end;
$function$
;
