CREATE OR REPLACE FUNCTION public.issue_reward_coupon(p_user_id uuid, p_source_type text, p_source_key text, p_discount_percent numeric, p_validity_days integer, p_target_type text DEFAULT 'subscription'::text, p_target_ids uuid[] DEFAULT '{}'::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_ledger_id uuid;v_coupon_id uuid;v_code text;v_target text:=coalesce(p_target_type,'subscription');
begin
 if p_user_id is null or p_source_type not in ('referral','loyalty') or p_discount_percent<=0 or p_discount_percent>100 or p_validity_days<1 or v_target not in ('subscription','book') then
  raise exception 'Invalid reward parameters';
 end if;
 select id into v_ledger_id from public.reward_ledger where source_key=p_source_key;
 if v_ledger_id is not null then return v_ledger_id; end if;
 v_code:='RW'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
 if v_target='subscription' then
  insert into public.subscription_coupons(code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,created_by,applies_to_all,owner_user_id)
  values(v_code,case when p_source_type='referral' then 'مكافأة الإحالات - اشتراكات' else 'مكافأة الولاء - اشتراكات' end,
   'percent',p_discount_percent,now(),now()+make_interval(days=>p_validity_days),1,true,p_user_id,cardinality(coalesce(p_target_ids,'{}'))=0,p_user_id)
  returning id into v_coupon_id;
  if cardinality(coalesce(p_target_ids,'{}'))>0 then
   insert into public.subscription_coupon_plans(coupon_id,plan_id) select v_coupon_id,x from unnest(p_target_ids) x;
  end if;
  insert into public.reward_ledger(user_id,source_type,source_key,reward_type,coupon_id,expires_at)
  values(p_user_id,p_source_type,p_source_key,'subscription_coupon',v_coupon_id,now()+make_interval(days=>p_validity_days))
  returning id into v_ledger_id;
  update public.subscription_coupons set reward_ledger_id=v_ledger_id where id=v_coupon_id;
 else
  insert into public.book_coupons(code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,created_by,applies_to_all,owner_user_id)
  values(v_code,case when p_source_type='referral' then 'مكافأة الإحالات - كتب' else 'مكافأة الولاء - كتب' end,
   'percent',p_discount_percent,now(),now()+make_interval(days=>p_validity_days),1,true,p_user_id,cardinality(coalesce(p_target_ids,'{}'))=0,p_user_id)
  returning id into v_coupon_id;
  if cardinality(coalesce(p_target_ids,'{}'))>0 then
   insert into public.book_coupon_books(coupon_id,book_id) select v_coupon_id,x from unnest(p_target_ids) x;
  end if;
  insert into public.reward_ledger(user_id,source_type,source_key,reward_type,book_coupon_id,expires_at)
  values(p_user_id,p_source_type,p_source_key,'book_coupon',v_coupon_id,now()+make_interval(days=>p_validity_days))
  returning id into v_ledger_id;
  update public.book_coupons set reward_ledger_id=v_ledger_id where id=v_coupon_id;
 end if;
 return v_ledger_id;
end;
$function$
;
revoke execute on function public.issue_reward_coupon(uuid,text,text,numeric,integer,text,uuid[]) from public,anon,authenticated;
grant execute on function public.issue_reward_coupon(uuid,text,text,numeric,integer,text,uuid[]) to postgres;