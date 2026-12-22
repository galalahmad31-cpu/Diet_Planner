-- Shared server-side price calculation. Product-specific coupon eligibility, use limits and redemption remain isolated.
create or replace function private.calculate_coupon_amounts(
  p_original_amount numeric,
  p_discount_type text,
  p_discount_value numeric
)
returns table(original_amount numeric(12,2), discount_amount numeric(12,2), final_amount numeric(12,2))
language plpgsql
immutable
security invoker
set search_path = ''
as $function$
declare
  v_original numeric(12,2);
  v_discount numeric(12,2);
  v_final numeric(12,2);
begin
  if p_original_amount is null or p_original_amount::text in ('NaN','Infinity','-Infinity') or p_original_amount <= 0
     or p_discount_value is null or p_discount_value::text in ('NaN','Infinity','-Infinity') or p_discount_value < 0
     or p_discount_type is null or p_discount_type not in ('percent','fixed','final_price')
     or (p_discount_type = 'percent' and p_discount_value > 100) then
    raise exception 'Invalid coupon pricing input' using errcode='22023';
  end if;
  v_original := round(p_original_amount,2);
  v_discount := case p_discount_type
    when 'percent' then round(v_original*p_discount_value/100,2)
    when 'fixed' then least(v_original,p_discount_value)
    when 'final_price' then greatest(0,v_original-least(v_original,p_discount_value))
  end;
  v_final := round(greatest(0.01,v_original-v_discount),2);
  v_discount := round(v_original-v_final,2);
  return query select v_original,v_discount,v_final;
end;
$function$;

revoke all on function private.calculate_coupon_amounts(numeric,text,numeric) from public, anon, authenticated;


CREATE OR REPLACE FUNCTION public.preview_book_coupon(p_book_id uuid, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_user uuid:=auth.uid(); v_book record; v_coupon record; v_use record;
 v_original numeric(12,2); v_discount numeric(12,2); v_final numeric(12,2); v_used integer; v_has_use boolean:=false;
begin
 if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
 select b.id,b.price,b.is_free,b.status into v_book from public.books b where b.id=p_book_id;
 if not found or v_book.status<>'published' or v_book.is_free then raise exception 'book_not_eligible' using errcode='22023'; end if;
 select c.* into v_coupon from public.book_coupons c where upper(c.code)=upper(btrim(p_code)) limit 1 for update;
 if not found or not v_coupon.is_active or (v_coupon.owner_user_id is not null and v_coupon.owner_user_id<>v_user)
  or (v_coupon.starts_at is not null and now()<v_coupon.starts_at) or (v_coupon.expires_at is not null and now()>v_coupon.expires_at)
 then raise exception 'coupon_invalid_or_expired' using errcode='22023'; end if;
 if not v_coupon.applies_to_all and not exists(select 1 from public.book_coupon_books cb where cb.coupon_id=v_coupon.id and cb.book_id=p_book_id)
 then raise exception 'coupon_not_applicable_to_book' using errcode='22023'; end if;
 select u.* into v_use from public.book_coupon_uses u where u.coupon_id=v_coupon.id and u.user_id=v_user and u.book_id=p_book_id;
 v_has_use:=found;
 if v_has_use and v_use.submitted_at is not null and v_use.state<>'rejected' then raise exception 'coupon_already_submitted' using errcode='23505'; end if;
 if v_has_use and v_use.submitted_at is not null and v_use.state='rejected' then
  return jsonb_build_object('coupon_id',v_coupon.id,'code',v_use.code_snapshot,'original_amount',v_use.original_amount,'discount_amount',v_use.discount_amount,'final_amount',v_use.final_amount,'title',v_coupon.title);
 end if;
 select count(*)::integer into v_used from public.book_coupon_uses u where u.coupon_id=v_coupon.id and u.submitted_at is not null;
 if v_coupon.max_uses is not null and v_used>=v_coupon.max_uses then raise exception 'coupon_usage_limit_reached' using errcode='22023'; end if;
 select a.original_amount,a.discount_amount,a.final_amount
 into v_original,v_discount,v_final
 from private.calculate_coupon_amounts(v_book.price,v_coupon.discount_type,v_coupon.discount_value) a;
 insert into public.book_coupon_uses(coupon_id,user_id,book_id,code_snapshot,original_amount,discount_amount,final_amount,state,applied_at,updated_at)
 values(v_coupon.id,v_user,p_book_id,upper(btrim(p_code)),v_original,v_discount,v_final,'applied_not_submitted',now(),now())
 on conflict(coupon_id,user_id,book_id) do update set code_snapshot=excluded.code_snapshot,original_amount=excluded.original_amount,
 discount_amount=excluded.discount_amount,final_amount=excluded.final_amount,state='applied_not_submitted',applied_at=now(),updated_at=now()
 where public.book_coupon_uses.submitted_at is null;
 return jsonb_build_object('coupon_id',v_coupon.id,'code',upper(btrim(p_code)),'original_amount',v_original,'discount_amount',v_discount,'final_amount',v_final,'title',v_coupon.title);
end;
$function$;

CREATE OR REPLACE FUNCTION public.preview_subscription_coupon(p_plan_id uuid, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid:=auth.uid();
  v_plan public.subscription_plans%rowtype;
  v_coupon public.subscription_coupons%rowtype;
  v_used integer;
  v_original numeric(12,2);
  v_discount numeric(12,2);
  v_final numeric(12,2);
begin
  if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
  select * into v_plan from public.subscription_plans where id=p_plan_id and is_active=true;
  if not found or v_plan.is_free_trial or v_plan.price<=0 then raise exception 'plan_not_eligible_for_coupon' using errcode='22023'; end if;
  select * into v_coupon from public.subscription_coupons where upper(code)=upper(btrim(coalesce(p_code,''))) limit 1;
  if not found or not v_coupon.is_active or (v_coupon.owner_user_id is not null and v_coupon.owner_user_id<>v_user)
    or (v_coupon.starts_at is not null and now()<v_coupon.starts_at)
    or (v_coupon.expires_at is not null and now()>v_coupon.expires_at) then
    raise exception 'coupon_invalid_or_expired' using errcode='22023';
  end if;
  if not v_coupon.applies_to_all and not exists(select 1 from public.subscription_coupon_plans cp where cp.coupon_id=v_coupon.id and cp.plan_id=v_plan.id) then
    raise exception 'coupon_not_valid_for_selected_plan' using errcode='22023';
  end if;
  select count(*)::integer into v_used from public.subscription_coupon_uses u join public.subscriptions s on s.id=u.subscription_id
    where u.coupon_id=v_coupon.id and s.status in ('pending','paid');
  if v_coupon.max_uses is not null and v_used>=v_coupon.max_uses then raise exception 'coupon_usage_limit_reached' using errcode='22023'; end if;
  select a.original_amount,a.discount_amount,a.final_amount
  into v_original,v_discount,v_final
  from private.calculate_coupon_amounts(v_plan.price,v_coupon.discount_type,v_coupon.discount_value) a;
  return jsonb_build_object('coupon_id',v_coupon.id,'code',upper(btrim(p_code)),'title',v_coupon.title,
    'original_amount',v_original,'discount_amount',v_discount,'final_amount',v_final);
end;
$function$;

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
           or (v_coupon.owner_user_id is not null and v_coupon.owner_user_id <> v_user_id)
           or (v_coupon.starts_at is not null and now() < v_coupon.starts_at)
           or (v_coupon.expires_at is not null and now() > v_coupon.expires_at) then
          raise exception 'Coupon is invalid, expired, or assigned to another account';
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
        select a.original_amount,a.discount_amount,a.final_amount
        into v_original,v_discount,v_final
        from private.calculate_coupon_amounts(v_original,v_coupon.discount_type,v_coupon.discount_value) a;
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
$function$;

