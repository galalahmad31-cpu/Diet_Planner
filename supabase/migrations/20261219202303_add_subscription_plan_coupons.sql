-- Subscription-plan coupons are isolated from the existing book coupon workflow.
create table public.subscription_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  title text not null default '',
  discount_type text not null check (discount_type in ('percent','fixed','final_price')),
  discount_value numeric(12,2) not null check (discount_value > 0),
  starts_at timestamptz,
  expires_at timestamptz,
  max_uses integer check (max_uses is null or max_uses > 0),
  is_active boolean not null default true,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscription_coupon_code_format check (code = upper(btrim(code)) and code ~ '^[A-Z0-9_-]{3,40}$'),
  constraint subscription_coupon_percent_value check (discount_type <> 'percent' or discount_value <= 100),
  constraint subscription_coupon_dates check (expires_at is null or starts_at is null or expires_at > starts_at)
);
create unique index subscription_coupons_code_unique on public.subscription_coupons (upper(code));
create index subscription_coupons_active_idx on public.subscription_coupons (is_active, starts_at, expires_at);

alter table public.subscriptions
  add column original_amount numeric(12,2),
  add column discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  add column final_amount numeric(12,2),
  add column coupon_id uuid references public.subscription_coupons(id) on delete set null,
  add column coupon_code_snapshot text;

create table public.subscription_coupon_uses (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.subscription_coupons(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid not null unique references public.subscriptions(id) on delete cascade,
  code_snapshot text not null,
  original_amount numeric(12,2) not null check (original_amount > 0),
  discount_amount numeric(12,2) not null check (discount_amount >= 0),
  final_amount numeric(12,2) not null check (final_amount > 0),
  created_at timestamptz not null default now(),
  unique (coupon_id, user_id, subscription_id)
);
create index subscription_coupon_uses_coupon_idx on public.subscription_coupon_uses(coupon_id, created_at desc);
create index subscription_coupon_uses_user_idx on public.subscription_coupon_uses(user_id, created_at desc);

alter table public.subscription_coupons enable row level security;
alter table public.subscription_coupon_uses enable row level security;
create policy subscription_coupons_admin_all on public.subscription_coupons
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy subscription_coupon_uses_admin_read on public.subscription_coupon_uses
  for select to authenticated using ((select public.is_admin()));
create policy subscription_coupon_uses_owner_read on public.subscription_coupon_uses
  for select to authenticated using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.subscription_coupons to authenticated;
grant select on public.subscription_coupon_uses to authenticated;
grant select, insert on public.subscription_coupon_uses to service_role;

create or replace function public.preview_subscription_coupon(p_plan_id uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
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
$function$;

-- Replace the previous 4-argument function to avoid ambiguous PostgREST overloads.
drop function public.create_subscription(uuid, text, text, text);
create function public.create_subscription(
  p_plan_id uuid,
  p_full_name text default null,
  p_notes text default null,
  p_payment_proof_path text default null,
  p_coupon_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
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
$function$;

revoke all on function public.preview_subscription_coupon(uuid,text) from public, anon;
revoke all on function public.create_subscription(uuid,text,text,text,text) from public, anon;
grant execute on function public.preview_subscription_coupon(uuid,text) to authenticated;
grant execute on function public.create_subscription(uuid,text,text,text,text) to authenticated;
