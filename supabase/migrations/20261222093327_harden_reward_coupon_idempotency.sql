-- Make reward coupon issuance safe under concurrent/retried reward evaluation.
-- Product-specific coupon tables remain separate; the source key is the idempotency boundary.
create or replace function public.issue_reward_coupon(
  p_user_id uuid,
  p_source_type text,
  p_source_key text,
  p_discount_percent numeric,
  p_validity_days integer,
  p_target_type text default 'subscription'::text,
  p_target_ids uuid[] default '{}'::uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ledger_id uuid;
  v_coupon_id uuid;
  v_code text;
  v_target text := coalesce(p_target_type,'subscription');
  v_target_ids uuid[] := coalesce(p_target_ids,'{}'::uuid[]);
begin
  if p_user_id is null
     or p_source_type is null or p_source_type not in ('referral','loyalty')
     or nullif(btrim(p_source_key),'') is null
     or p_discount_percent is null or p_discount_percent<=0 or p_discount_percent>100
     or p_validity_days is null or p_validity_days<1
     or v_target not in ('subscription','book')
     or array_position(v_target_ids,null) is not null
     or cardinality(v_target_ids) <> (select count(distinct target_id) from unnest(v_target_ids) as targets(target_id)) then
    raise exception 'Invalid reward parameters' using errcode='22023';
  end if;

  -- Serialize only identical reward events; unrelated users/rewards proceed concurrently.
  perform pg_advisory_xact_lock(hashtextextended(p_source_key, 9876));

  select id into v_ledger_id
  from public.reward_ledger
  where source_key=p_source_key;

  if v_ledger_id is not null then
    if not exists (
      select 1 from public.reward_ledger
      where id=v_ledger_id and user_id=p_user_id and source_type=p_source_type
        and reward_type=case when v_target='book' then 'book_coupon' else 'subscription_coupon' end
    ) then
      raise exception 'Reward source key is already assigned to a different reward' using errcode='23505';
    end if;
    return v_ledger_id;
  end if;

  if cardinality(v_target_ids)>0 then
    if v_target='subscription' and exists (
      select 1 from unnest(v_target_ids) x(id)
      left join public.subscription_plans p on p.id=x.id
      where p.id is null or p.is_free_trial or p.price<=0
    ) then
      raise exception 'Reward contains an invalid subscription target' using errcode='22023';
    elsif v_target='book' and exists (
      select 1 from unnest(v_target_ids) x(id)
      left join public.books b on b.id=x.id
      where b.id is null or b.is_free or b.status<>'published'
    ) then
      raise exception 'Reward contains an invalid book target' using errcode='22023';
    end if;
  end if;

  v_code := 'RW'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));

  if v_target='subscription' then
    insert into public.subscription_coupons(
      code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,
      created_by,applies_to_all,owner_user_id
    ) values (
      v_code,
      case when p_source_type='referral' then 'مكافأة الإحالات - اشتراكات' else 'مكافأة الولاء - اشتراكات' end,
      'percent',p_discount_percent,now(),now()+make_interval(days=>p_validity_days),
      1,true,p_user_id,cardinality(v_target_ids)=0,p_user_id
    ) returning id into v_coupon_id;

    if cardinality(v_target_ids)>0 then
      insert into public.subscription_coupon_plans(coupon_id,plan_id)
      select v_coupon_id,x from unnest(v_target_ids) x;
    end if;

    insert into public.reward_ledger(user_id,source_type,source_key,reward_type,coupon_id,expires_at)
    values(p_user_id,p_source_type,p_source_key,'subscription_coupon',v_coupon_id,now()+make_interval(days=>p_validity_days))
    returning id into v_ledger_id;

    update public.subscription_coupons set reward_ledger_id=v_ledger_id where id=v_coupon_id;
  else
    insert into public.book_coupons(
      code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,
      created_by,applies_to_all,owner_user_id
    ) values (
      v_code,
      case when p_source_type='referral' then 'مكافأة الإحالات - كتب' else 'مكافأة الولاء - كتب' end,
      'percent',p_discount_percent,now(),now()+make_interval(days=>p_validity_days),
      1,true,p_user_id,cardinality(v_target_ids)=0,p_user_id
    ) returning id into v_coupon_id;

    if cardinality(v_target_ids)>0 then
      insert into public.book_coupon_books(coupon_id,book_id)
      select v_coupon_id,x from unnest(v_target_ids) x;
    end if;

    insert into public.reward_ledger(user_id,source_type,source_key,reward_type,book_coupon_id,expires_at)
    values(p_user_id,p_source_type,p_source_key,'book_coupon',v_coupon_id,now()+make_interval(days=>p_validity_days))
    returning id into v_ledger_id;

    update public.book_coupons set reward_ledger_id=v_ledger_id where id=v_coupon_id;
  end if;

  return v_ledger_id;
end;
$function$;

revoke execute on function public.issue_reward_coupon(uuid,text,text,numeric,integer,text,uuid[]) from public,anon,authenticated;
grant execute on function public.issue_reward_coupon(uuid,text,text,numeric,integer,text,uuid[]) to postgres;
