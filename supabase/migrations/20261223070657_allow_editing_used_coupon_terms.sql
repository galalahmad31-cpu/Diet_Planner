-- Allow administrators to revise coupon terms after redemption.
-- Historical book and subscription transactions retain their immutable code/price snapshots.
create or replace function public.admin_update_book_coupon(
  p_coupon_id uuid,
  p_coupon jsonb,
  p_book_ids uuid[] default '{}'::uuid[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_coupon public.book_coupons%rowtype;
  v_usage_count integer;
  v_max_user_uses integer := 0;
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
  select coalesce(max(user_uses),0)::integer into v_max_user_uses
  from (
    select count(*)::integer as user_uses
    from public.book_coupon_uses
    where coupon_id = p_coupon_id and submitted_at is not null
    group by user_id
  ) per_user;

  v_code := upper(btrim(coalesce(p_coupon->>'code', v_coupon.code)));
  v_title := btrim(coalesce(p_coupon->>'title', v_coupon.title));
  v_type := coalesce(p_coupon->>'discount_type', v_coupon.discount_type);
  v_value := coalesce(nullif(p_coupon->>'discount_value', '')::numeric, v_coupon.discount_value);
  v_starts_at := nullif(p_coupon->>'starts_at', '')::timestamptz;
  v_expires_at := nullif(p_coupon->>'expires_at', '')::timestamptz;
  v_max_uses := nullif(p_coupon->>'max_uses', '')::integer;
  v_applies_to_all := coalesce((p_coupon->>'applies_to_all')::boolean, v_coupon.applies_to_all);

  if v_code !~ '^[A-Z0-9_-]{3,40}$' then
    raise exception 'صيغة كود الخصم غير صحيحة.' using errcode = '22023';
  end if;
  if v_type not in ('percent', 'fixed', 'final_price') or v_value <= 0
     or (v_type = 'percent' and v_value > 100) then
    raise exception 'نوع أو قيمة الخصم غير صحيحة.' using errcode = '22023';
  end if;
  if v_expires_at is not null and v_starts_at is not null and v_expires_at <= v_starts_at then
    raise exception 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية.' using errcode = '22023';
  end if;
  if v_max_uses is not null and v_max_uses < 1 then
    raise exception 'الحد الأقصى للاستخدام يجب أن يكون عددًا موجبًا.' using errcode = '22023';
  end if;
  if v_max_uses is not null and v_max_uses < v_max_user_uses then
    raise exception 'الحد الأقصى الجديد أقل من أعلى عدد استخدامات مسجل لمستخدم واحد (%).', v_max_user_uses using errcode = '22023';
  end if;

  if not v_applies_to_all then
    select count(*)::integer into v_book_count
    from public.books
    where id = any(coalesce(p_book_ids, '{}'::uuid[])) and is_free = false;
    if coalesce(cardinality(p_book_ids), 0) = 0
       or v_book_count <> (select count(distinct x) from unnest(p_book_ids) as x) then
      raise exception 'اختر كتابًا مدفوعًا واحدًا على الأقل.' using errcode = '22023';
    end if;
  end if;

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
  return v_usage_count;
end;
$function$;
revoke all on function public.admin_update_book_coupon(uuid,jsonb,uuid[]) from public,anon;
grant execute on function public.admin_update_book_coupon(uuid,jsonb,uuid[]) to authenticated;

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
  v_max_user_uses integer := 0;
  v_code text := upper(btrim(coalesce(p_coupon->>'code','')));
  v_title text := btrim(coalesce(p_coupon->>'title',''));
  v_type text := p_coupon->>'discount_type';
  v_value numeric := nullif(p_coupon->>'discount_value','')::numeric;
  v_start timestamptz := nullif(p_coupon->>'starts_at','')::timestamptz;
  v_end timestamptz := nullif(p_coupon->>'expires_at','')::timestamptz;
  v_limit integer := nullif(p_coupon->>'max_uses','')::integer;
  v_all boolean := coalesce((p_coupon->>'applies_to_all')::boolean,true);
  v_plan_ids uuid[] := array(
    select value::uuid
    from jsonb_array_elements_text(coalesce(p_coupon->'plan_ids','[]'::jsonb)) as x(value)
  );
  v_valid_count integer := 0;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'غير مصرح بإدارة الكوبون.' using errcode='42501';
  end if;
  if p_coupon is null or v_code !~ '^[A-Z0-9_-]{3,40}$'
     or v_type is null or v_type not in ('percent','fixed','final_price')
     or v_value is null or v_value<=0 or (v_type='percent' and v_value>100) then
    raise exception 'بيانات الكوبون غير صحيحة.' using errcode='22023';
  end if;
  if v_end is not null and v_start is not null and v_end<=v_start then
    raise exception 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية.' using errcode='22023';
  end if;
  if v_limit is not null and v_limit<1 then
    raise exception 'حد الاستخدام غير صحيح.' using errcode='22023';
  end if;
  if v_all and coalesce(cardinality(v_plan_ids),0)>0 then
    raise exception 'لا ترسل باقات محددة عند اختيار جميع الباقات.' using errcode='22023';
  end if;
  if not v_all then
    select count(*)::integer into v_valid_count
    from public.subscription_plans p
    where p.id=any(v_plan_ids) and p.is_free_trial=false and p.price>0
      and (p.is_active=true or exists (
        select 1 from public.subscription_coupon_plans cp
        where cp.coupon_id=p_coupon_id and cp.plan_id=p.id
      ));
    if coalesce(cardinality(v_plan_ids),0)=0
       or v_valid_count<>(select count(distinct x) from unnest(v_plan_ids) as ids(x)) then
      raise exception 'اختر باقة مدفوعة ونشطة وصالحة.' using errcode='22023';
    end if;
  end if;

  if p_coupon_id is null then
    insert into public.subscription_coupons(
      code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,applies_to_all
    ) values(v_code,v_title,v_type,v_value,v_start,v_end,v_limit,true,v_all)
    returning id into p_coupon_id;
  else
    select * into v_coupon
    from public.subscription_coupons
    where id=p_coupon_id
    for update;
    if not found then raise exception 'الكوبون غير موجود.' using errcode='P0002'; end if;

    select count(*)::integer into v_count
    from public.subscription_coupon_uses
    where coupon_id=p_coupon_id;
    select coalesce(max(user_uses),0)::integer into v_max_user_uses
    from (
      select count(*)::integer as user_uses
      from public.subscription_coupon_uses u
      join public.subscriptions s on s.id=u.subscription_id
      where u.coupon_id=p_coupon_id and s.status in ('pending','paid')
      group by u.user_id
    ) per_user;
    if v_limit is not null and v_limit<v_max_user_uses then
      raise exception 'الحد الأقصى أقل من أعلى عدد استخدامات مسجل لمستخدم واحد (%).', v_max_user_uses using errcode='22023';
    end if;

    update public.subscription_coupons
    set code=v_code,title=v_title,discount_type=v_type,discount_value=v_value,
        starts_at=v_start,expires_at=v_end,max_uses=v_limit,
        applies_to_all=v_all,updated_at=now()
    where id=p_coupon_id;
    delete from public.subscription_coupon_plans where coupon_id=p_coupon_id;
  end if;

  if not v_all then
    insert into public.subscription_coupon_plans(coupon_id,plan_id)
    select p_coupon_id,x from (select distinct unnest(v_plan_ids) as x) selected;
  end if;
  return v_count;
end;
$function$;
revoke all on function public.admin_save_subscription_coupon(uuid,jsonb) from public,anon;
grant execute on function public.admin_save_subscription_coupon(uuid,jsonb) to authenticated;
