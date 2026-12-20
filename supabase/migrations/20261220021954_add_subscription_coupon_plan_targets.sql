alter table public.subscription_coupons add column if not exists applies_to_all boolean not null default true;

create table if not exists public.subscription_coupon_plans (
  coupon_id uuid not null references public.subscription_coupons(id) on delete cascade,
  plan_id uuid not null references public.subscription_plans(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (coupon_id, plan_id)
);
create index if not exists subscription_coupon_plans_plan_idx on public.subscription_coupon_plans(plan_id, coupon_id);
alter table public.subscription_coupon_plans enable row level security;
revoke all on public.subscription_coupon_plans from anon, authenticated;
grant select on public.subscription_coupon_plans to authenticated;
drop policy if exists subscription_coupon_plans_admin_read on public.subscription_coupon_plans;
create policy subscription_coupon_plans_admin_read on public.subscription_coupon_plans for select to authenticated using ((select public.is_admin()));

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
  if not v_all then
    select count(*)::integer into v_valid_count from public.subscription_plans p
    where p.id=any(v_plan_ids) and p.is_active=true and p.is_free_trial=false and p.price>0;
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
    if v_count>0 and (v_code is distinct from v_coupon.code or v_type is distinct from v_coupon.discount_type or v_value is distinct from v_coupon.discount_value or v_all is distinct from v_coupon.applies_to_all) then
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

CREATE OR REPLACE FUNCTION public.preview_subscription_coupon(p_plan_id uuid, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := auth.uid();
  v_plan public.subscription_plans%rowtype;
  v_coupon public.subscription_coupons%rowtype;
  v_used integer;
  v_original numeric(12,2);
  v_discount numeric(12,2);
  v_final numeric(12,2);
begin
  if v_user is null then raise exception 'authentication_required' using errcode = '28000'; end if;
  select * into v_plan from public.subscription_plans where id = p_plan_id and is_active = true;
  if not found or v_plan.is_free_trial or v_plan.price <= 0 then
    raise exception 'plan_not_eligible_for_coupon' using errcode = '22023';
  end if;
  select * into v_coupon from public.subscription_coupons
  where upper(code) = upper(btrim(coalesce(p_code,''))) limit 1;
  if not found or not v_coupon.is_active
     or (v_coupon.starts_at is not null and now() < v_coupon.starts_at)
     or (v_coupon.expires_at is not null and now() > v_coupon.expires_at) then
    raise exception 'coupon_invalid_or_expired' using errcode = '22023';
  end if;
  if not v_coupon.applies_to_all and not exists (
    select 1 from public.subscription_coupon_plans cp
    where cp.coupon_id = v_coupon.id and cp.plan_id = v_plan.id
  ) then
    raise exception 'coupon_not_valid_for_selected_plan' using errcode = '22023';
  end if;
  select count(*)::integer into v_used
  from public.subscription_coupon_uses u
  join public.subscriptions s on s.id = u.subscription_id
  where u.coupon_id = v_coupon.id and s.status in ('pending','paid');
  if v_coupon.max_uses is not null and v_used >= v_coupon.max_uses then
    raise exception 'coupon_usage_limit_reached' using errcode = '22023';
  end if;
  v_original := round(v_plan.price, 2);
  v_discount := case v_coupon.discount_type
    when 'percent' then round(v_original * v_coupon.discount_value / 100, 2)
    when 'fixed' then least(v_original, v_coupon.discount_value)
    when 'final_price' then greatest(0, v_original - least(v_original, v_coupon.discount_value))
  end;
  v_final := round(greatest(0.01, v_original - v_discount), 2);
  v_discount := round(v_original - v_final, 2);
  return jsonb_build_object(
    'coupon_id', v_coupon.id, 'code', upper(btrim(p_code)), 'title', v_coupon.title,
    'original_amount', v_original, 'discount_amount', v_discount, 'final_amount', v_final
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.create_subscription(p_plan_id uuid, p_full_name text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_payment_proof_path text DEFAULT NULL::text, p_coupon_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_plan public.subscription_plans%rowtype;
  v_coupon public.subscription_coupons%rowtype;
  v_existing_trial boolean;
  v_has_active boolean;
  v_result public.subscriptions;
  v_error text;
  v_provider text;
  v_provider_id text;
  v_email text;
  v_original numeric(12,2);
  v_discount numeric(12,2) := 0;
  v_final numeric(12,2);
  v_used integer;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  begin
    if public.is_admin() then raise exception 'Admins manage subscriptions directly'; end if;
    perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

    select * into v_plan from public.subscription_plans
    where id = p_plan_id and is_active = true for share;
    if not found then raise exception 'Subscription plan is not available'; end if;
    if v_plan.duration_days is null or v_plan.duration_days <= 0 then raise exception 'Invalid plan duration'; end if;

    if v_plan.is_free_trial then
      if nullif(btrim(coalesce(p_coupon_code,'')), '') is not null then
        raise exception 'Coupons cannot be applied to free trials';
      end if;
      if p_payment_proof_path is not null then raise exception 'Free-trial requests must not include a payment proof'; end if;
      select i.provider, coalesce(i.identity_data->>'sub', i.id::text), u.email
      into v_provider, v_provider_id, v_email
      from auth.identities i join auth.users u on u.id = i.user_id
      where i.user_id = v_user_id and i.provider in ('google', 'email')
      order by case when i.provider = 'google' then 0 else 1 end, i.created_at limit 1;
      if v_provider is null then raise exception 'No supported authentication identity found'; end if;
      select exists(select 1 from public.trial_claims tc where tc.provider = v_provider and tc.provider_id = v_provider_id)
      into v_existing_trial;
      if v_existing_trial then raise exception 'Free trial has already been used'; end if;
    else
      if p_payment_proof_path is null
         or left(p_payment_proof_path, length(v_user_id::text) + 1) <> v_user_id::text || '/' then
        raise exception 'A payment proof uploaded to your own account folder is required';
      end if;
      if not exists (
        select 1 from storage.objects o
        where o.bucket_id = 'subscription-proofs' and o.name = p_payment_proof_path
          and split_part(o.name, '/', 1) = v_user_id::text
      ) then raise exception 'Payment proof was not found in your account folder'; end if;

      v_original := round(v_plan.price, 2);
      v_final := v_original;
      if nullif(btrim(coalesce(p_coupon_code,'')), '') is not null then
        select * into v_coupon from public.subscription_coupons
        where upper(code) = upper(btrim(p_coupon_code)) limit 1 for update;
        if not found or not v_coupon.is_active
           or (v_coupon.starts_at is not null and now() < v_coupon.starts_at)
           or (v_coupon.expires_at is not null and now() > v_coupon.expires_at) then
          raise exception 'Coupon is invalid or expired';
        end if;
        if not v_coupon.applies_to_all and not exists (
        select 1 from public.subscription_coupon_plans cp
        where cp.coupon_id = v_coupon.id and cp.plan_id = v_plan.id
        ) then
        raise exception 'coupon_not_valid_for_selected_plan' using errcode = '22023';
        end if;
        
        select count(*)::integer into v_used
        from public.subscription_coupon_uses u
        join public.subscriptions s on s.id = u.subscription_id
        where u.coupon_id = v_coupon.id and s.status in ('pending','paid');
        if v_coupon.max_uses is not null and v_used >= v_coupon.max_uses then
          raise exception 'Coupon usage limit reached';
        end if;
        v_discount := case v_coupon.discount_type
          when 'percent' then round(v_original * v_coupon.discount_value / 100, 2)
          when 'fixed' then least(v_original, v_coupon.discount_value)
          when 'final_price' then greatest(0, v_original - least(v_original, v_coupon.discount_value))
        end;
        v_final := round(greatest(0.01, v_original - v_discount), 2);
        v_discount := round(v_original - v_final, 2);
      end if;
    end if;

    select exists(select 1 from public.subscriptions where user_id = v_user_id and is_free_trial = true)
    into v_existing_trial;
    if v_plan.is_free_trial and v_existing_trial then raise exception 'Free trial has already been used'; end if;
    select exists(select 1 from public.subscriptions where user_id = v_user_id and status = 'paid'
      and start_date <= current_date and expiry_date >= current_date) into v_has_active;
    if v_plan.is_free_trial and v_has_active then raise exception 'You already have an active subscription'; end if;

    perform set_config('app.internal_subscription_change', 'cancel_pending', true);
    update public.subscriptions set status = 'canceled', updated_at = now()
    where user_id = v_user_id and status = 'pending';
    perform set_config('app.internal_subscription_change', '', true);

    if v_plan.is_free_trial then perform set_config('app.internal_subscription_change', 'create_free_trial', true); end if;
    insert into public.subscriptions (
      user_id, status, notes, full_name, plan_id, payment_proof_path, is_free_trial,
      duration_days_snapshot, original_amount, discount_amount, final_amount, coupon_id, coupon_code_snapshot
    ) values (
      v_user_id, case when v_plan.is_free_trial then 'paid' else 'pending' end,
      p_notes, p_full_name, v_plan.id, p_payment_proof_path, v_plan.is_free_trial,
      v_plan.duration_days,
      case when v_plan.is_free_trial then null else v_original end,
      case when v_plan.is_free_trial then 0 else v_discount end,
      case when v_plan.is_free_trial then null else v_final end,
      case when v_plan.is_free_trial then null else v_coupon.id end,
      case when v_plan.is_free_trial or v_coupon.id is null then null else upper(btrim(p_coupon_code)) end
    ) returning * into v_result;
    perform set_config('app.internal_subscription_change', '', true);

    if v_coupon.id is not null then
      insert into public.subscription_coupon_uses(
        coupon_id, user_id, subscription_id, code_snapshot, original_amount, discount_amount, final_amount
      ) values (
        v_coupon.id, v_user_id, v_result.id, upper(btrim(p_coupon_code)), v_original, v_discount, v_final
      );
    end if;

    if v_plan.is_free_trial then
      insert into public.trial_claims(user_id, provider, provider_id, email_key, subscription_id)
      values(v_user_id, v_provider, v_provider_id, null, v_result.id);
    end if;
    return jsonb_build_object('success', true, 'subscription', to_jsonb(v_result));
  exception when others then
    v_error := sqlerrm;
    perform set_config('app.internal_subscription_change', '', true);
    raise log 'create_subscription failed: user_id=% plan_id=% error=%', v_user_id, p_plan_id, v_error;
    return jsonb_build_object('success', false, 'error', v_error);
  end;
end;
$function$
;

revoke all on function public.preview_subscription_coupon(uuid,text) from public,anon;
revoke all on function public.create_subscription(uuid,text,text,text,text) from public,anon;
grant execute on function public.preview_subscription_coupon(uuid,text) to authenticated;
grant execute on function public.create_subscription(uuid,text,text,text,text) to authenticated;
