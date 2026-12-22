alter table public.reward_rules add column if not exists target_type text not null default 'subscription', add column if not exists target_ids uuid[] not null default '{}'::uuid[];
alter table public.reward_rules drop constraint if exists reward_rules_target_type_check;
alter table public.reward_rules add constraint reward_rules_target_type_check check(target_type in ('subscription','book'));
alter table public.reward_ledger add column if not exists book_coupon_id uuid;
alter table public.book_coupons add column if not exists owner_user_id uuid references auth.users(id) on delete cascade, add column if not exists reward_ledger_id uuid references public.reward_ledger(id) on delete set null;
create unique index if not exists book_coupons_reward_ledger_id_uidx on public.book_coupons(reward_ledger_id) where reward_ledger_id is not null;
alter table public.reward_ledger drop constraint if exists reward_ledger_reward_type_check;
alter table public.reward_ledger add constraint reward_ledger_reward_type_check check(reward_type in ('subscription_coupon','book_coupon'));
alter table public.reward_ledger drop constraint if exists reward_ledger_coupon_target_check;
alter table public.reward_ledger add constraint reward_ledger_coupon_target_check check((coupon_id is not null and book_coupon_id is null and reward_type='subscription_coupon') or (coupon_id is null and book_coupon_id is not null and reward_type='book_coupon'));
alter table public.reward_ledger drop constraint if exists reward_ledger_book_coupon_id_fkey;
alter table public.reward_ledger add constraint reward_ledger_book_coupon_id_fkey foreign key(book_coupon_id) references public.book_coupons(id) on delete restrict;
create index if not exists reward_rules_target_type_idx on public.reward_rules(rule_type,target_type);

CREATE OR REPLACE FUNCTION public.admin_save_reward_rule(p_rule jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid;v_type text;v_threshold integer;v_discount numeric;v_days integer;v_max integer;v_active boolean;v_target text;v_target_ids uuid[];
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 v_id:=nullif(p_rule->>'id','')::uuid;v_type:=p_rule->>'rule_type';v_threshold:=(p_rule->>'threshold_value')::integer;
 v_discount:=(p_rule->>'discount_percent')::numeric;v_days:=coalesce(nullif(p_rule->>'validity_days','')::integer,30);
 v_max:=nullif(p_rule->>'max_rewards_per_user','')::integer;v_active:=coalesce((p_rule->>'is_active')::boolean,false);
 v_target:=coalesce(nullif(p_rule->>'target_type',''),'subscription');
 v_target_ids:=coalesce(array(select distinct id::uuid from jsonb_array_elements_text(coalesce(p_rule->'target_ids','[]'::jsonb)) as ids(id)),'{}'::uuid[]);
 if v_type not in ('referral','loyalty') or v_threshold<=0 or v_discount<=0 or v_discount>100 or v_days<=0 or (v_max is not null and v_max<1) or v_target not in ('subscription','book') then raise exception 'Invalid reward rule'; end if;
 if cardinality(v_target_ids)>0 then
  if v_target='subscription' and exists(select 1 from unnest(v_target_ids) x(id) left join public.subscription_plans p on p.id=x.id where p.id is null or p.is_free_trial or p.price<=0) then raise exception 'Selected subscription plans must be existing paid plans';
  elsif v_target='book' and exists(select 1 from unnest(v_target_ids) x(id) left join public.books b on b.id=x.id where b.id is null or b.is_free or b.status<>'published') then raise exception 'Selected books must be published paid books'; end if;
 end if;
 if v_id is null then
  insert into public.reward_rules(rule_type,threshold_value,discount_percent,validity_days,max_rewards_per_user,is_active,target_type,target_ids)
  values(v_type,v_threshold,v_discount,v_days,v_max,v_active,v_target,v_target_ids) returning id into v_id;
 else
  update public.reward_rules set rule_type=v_type,threshold_value=v_threshold,discount_percent=v_discount,validity_days=v_days,max_rewards_per_user=v_max,is_active=v_active,target_type=v_target,target_ids=v_target_ids,updated_at=now() where id=v_id;
  if not found then raise exception 'Reward rule not found'; end if;
 end if;
 return v_id;
end;$function$
;

CREATE OR REPLACE FUNCTION public.evaluate_user_rewards(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; v_referrals integer; v_paid_days integer; v_count integer; v_milestone integer;
 v_referrals_enabled boolean; v_loyalty_enabled boolean;
begin
 if p_user_id is null then return; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,9876));
 select coalesce(enabled,false) and coalesce(referrals_enabled,false)
   and (coalesce(audience_mode,'all')='all' or p_user_id=any(coalesce(allowed_referrer_ids,'{}'::uuid[]))),
  coalesce(enabled,false) and coalesce(loyalty_enabled,false)
   and (coalesce(loyalty_audience_mode,'all')='all' or p_user_id=any(coalesce(loyalty_allowed_user_ids,'{}'::uuid[])))
 into v_referrals_enabled,v_loyalty_enabled from public.reward_program_settings where id=true;
 if not coalesce(v_referrals_enabled,false) and not coalesce(v_loyalty_enabled,false) then return; end if;
 select count(*)::integer into v_referrals from public.referral_attributions where referrer_user_id=p_user_id and status='qualified';
 select coalesce(sum(paid_days),0)::integer into v_paid_days from public.reward_subscription_events where user_id=p_user_id;
 for r in select * from public.reward_rules where is_active=true
  and ((rule_type='referral' and v_referrals_enabled) or (rule_type='loyalty' and v_loyalty_enabled))
 loop
  if r.rule_type='referral' then v_count:=v_referrals; else v_count:=v_paid_days; end if;
  v_milestone:=floor(v_count/r.threshold_value)::integer;
  if r.max_rewards_per_user is not null then v_milestone:=least(v_milestone,r.max_rewards_per_user); end if;
  if v_milestone>0 then
   perform public.issue_reward_coupon(p_user_id,r.rule_type,
    r.rule_type||':'||p_user_id::text||':'||r.id::text||':'||g::text,
    r.discount_percent,r.validity_days,r.target_type,r.target_ids)
   from generate_series(1,v_milestone) g;
  end if;
 end loop;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_my_rewards_dashboard()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_user uuid:=auth.uid(); v_settings public.reward_program_settings%rowtype; v_code text;
 v_referrals integer:=0;v_pending integer:=0;v_paid_days integer:=0;
 v_rewards jsonb:='[]'::jsonb;v_rules jsonb:='[]'::jsonb;
 v_ref_on boolean:=false;v_loyalty_on boolean:=false;v_referral_eligible boolean:=false;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 select * into v_settings from public.reward_program_settings where id=true;
 v_ref_on:=coalesce(v_settings.enabled,false) and coalesce(v_settings.referrals_enabled,false);
 v_loyalty_on:=coalesce(v_settings.enabled,false) and coalesce(v_settings.loyalty_enabled,false)
  and (coalesce(v_settings.loyalty_audience_mode,'all')='all' or v_user=any(coalesce(v_settings.loyalty_allowed_user_ids,'{}'::uuid[])));
 v_referral_eligible:=v_ref_on and (coalesce(v_settings.audience_mode,'all')='all' or
  (coalesce(v_settings.audience_mode,'all')='selected' and v_user=any(coalesce(v_settings.allowed_referrer_ids,'{}'::uuid[]))));
 if not v_referral_eligible and not v_loyalty_on then
  return jsonb_build_object('enabled',false,'referrals_enabled',false,'loyalty_enabled',false,'referral_code',null,
   'qualified_referrals',0,'pending_referrals',0,'paid_days',0,'rewards','[]'::jsonb,'rules','[]'::jsonb);
 end if;
 update public.reward_ledger set status='expired' where user_id=v_user and status='issued' and expires_at is not null and expires_at<=now();
 if v_referral_eligible then
  v_code:='U'||upper(substr(replace(v_user::text,'-',''),1,20));
  insert into public.referral_codes(code,owner_user_id,code_type,title) values(v_code,v_user,'user','كود الدعوة الشخصي')
  on conflict(owner_user_id) where code_type='user' do nothing;
  select code into v_code from public.referral_codes where owner_user_id=v_user and code_type='user' and is_active=true;
  select count(*) filter(where status='qualified')::integer,count(*) filter(where status='pending')::integer
  into v_referrals,v_pending from public.referral_attributions where referrer_user_id=v_user;
 end if;
 if v_loyalty_on then select coalesce(sum(paid_days),0)::integer into v_paid_days from public.reward_subscription_events where user_id=v_user; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'source_type',l.source_type,'status',l.status,'earned_at',l.earned_at,
  'expires_at',l.expires_at,'coupon_code',coalesce(sc.code,bc.code),'discount_value',coalesce(sc.discount_value,bc.discount_value),
  'target_type',case when l.book_coupon_id is not null then 'book' else 'subscription' end)
  order by l.earned_at desc),'[]'::jsonb)
 into v_rewards from public.reward_ledger l
 left join public.subscription_coupons sc on sc.id=l.coupon_id
 left join public.book_coupons bc on bc.id=l.book_coupon_id
 where l.user_id=v_user and ((l.source_type='referral' and v_referral_eligible) or (l.source_type='loyalty' and v_loyalty_on));
 select coalesce(jsonb_agg(jsonb_build_object('rule_type',rule_type,'threshold_value',threshold_value,
  'discount_percent',discount_percent,'max_rewards_per_user',max_rewards_per_user,'target_type',target_type)
  order by rule_type,threshold_value),'[]'::jsonb)
 into v_rules from public.reward_rules where is_active=true
  and ((rule_type='referral' and v_referral_eligible) or (rule_type='loyalty' and v_loyalty_on));
 return jsonb_build_object('enabled',v_referral_eligible or v_loyalty_on,'referrals_enabled',v_referral_eligible,
  'loyalty_enabled',v_loyalty_on,'referral_code',v_code,'qualified_referrals',coalesce(v_referrals,0),
  'pending_referrals',coalesce(v_pending,0),'paid_days',coalesce(v_paid_days,0),'rewards',v_rewards,'rules',v_rules);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.issue_reward_coupon(p_user_id uuid, p_source_type text, p_source_key text, p_discount_percent numeric, p_validity_days integer, p_target_type text DEFAULT 'subscription'::text, p_target_ids uuid[] DEFAULT '{}'::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_ledger_id uuid; v_coupon_id uuid; v_code text; v_target text:=coalesce(p_target_type,'subscription');
begin
 if p_user_id is null or p_source_type not in ('referral','loyalty') or p_discount_percent<=0 or p_discount_percent>100
   or p_validity_days<1 or v_target not in ('subscription','book') then raise exception 'Invalid reward parameters'; end if;
 select id into v_ledger_id from public.reward_ledger where source_key=p_source_key;
 if v_ledger_id is not null then return v_ledger_id; end if;
 v_code:='RW'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
 insert into public.reward_ledger(user_id,source_type,source_key,reward_type,expires_at)
 values(p_user_id,p_source_type,p_source_key,case when v_target='book' then 'book_coupon' else 'subscription_coupon' end,now()+make_interval(days=>p_validity_days))
 returning id into v_ledger_id;
 if v_target='subscription' then
   insert into public.subscription_coupons(code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,created_by,applies_to_all,owner_user_id,reward_ledger_id)
   values(v_code,case when p_source_type='referral' then 'مكافأة الإحالات - اشتراكات' else 'مكافأة الولاء - اشتراكات' end,
    'percent',p_discount_percent,now(),now()+make_interval(days=>p_validity_days),1,true,p_user_id,cardinality(coalesce(p_target_ids,'{}'))=0,p_user_id,v_ledger_id)
   returning id into v_coupon_id;
   if cardinality(coalesce(p_target_ids,'{}'))>0 then
     insert into public.subscription_coupon_plans(coupon_id,plan_id) select v_coupon_id,x from unnest(p_target_ids) x;
   end if;
   update public.reward_ledger set coupon_id=v_coupon_id where id=v_ledger_id;
 else
   insert into public.book_coupons(code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,created_by,applies_to_all,owner_user_id,reward_ledger_id)
   values(v_code,case when p_source_type='referral' then 'مكافأة الإحالات - كتب' else 'مكافأة الولاء - كتب' end,
    'percent',p_discount_percent,now(),now()+make_interval(days=>p_validity_days),1,true,p_user_id,cardinality(coalesce(p_target_ids,'{}'))=0,p_user_id,v_ledger_id)
   returning id into v_coupon_id;
   if cardinality(coalesce(p_target_ids,'{}'))>0 then
     insert into public.book_coupon_books(coupon_id,book_id) select v_coupon_id,x from unnest(p_target_ids) x;
   end if;
   update public.reward_ledger set book_coupon_id=v_coupon_id where id=v_ledger_id;
 end if;
 return v_ledger_id;
end;
$function$
;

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
 v_original:=v_book.price;
 v_discount:=case v_coupon.discount_type when 'percent' then round(v_original*v_coupon.discount_value/100,2)
  when 'fixed' then least(v_original,v_coupon.discount_value)
  when 'final_price' then greatest(0,v_original-least(v_original,v_coupon.discount_value)) end;
 v_final:=greatest(0.01,v_original-v_discount); v_discount:=v_original-v_final;
 insert into public.book_coupon_uses(coupon_id,user_id,book_id,code_snapshot,original_amount,discount_amount,final_amount,state,applied_at,updated_at)
 values(v_coupon.id,v_user,p_book_id,upper(btrim(p_code)),v_original,v_discount,v_final,'applied_not_submitted',now(),now())
 on conflict(coupon_id,user_id,book_id) do update set code_snapshot=excluded.code_snapshot,original_amount=excluded.original_amount,
 discount_amount=excluded.discount_amount,final_amount=excluded.final_amount,state='applied_not_submitted',applied_at=now(),updated_at=now()
 where public.book_coupon_uses.submitted_at is null;
 return jsonb_build_object('coupon_id',v_coupon.id,'code',upper(btrim(p_code)),'original_amount',v_original,'discount_amount',v_discount,'final_amount',v_final,'title',v_coupon.title);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.review_book_order(p_order_id uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_order record; v_user uuid:=auth.uid();
begin
 if v_user is null or not public.is_admin() then raise exception 'admin_required' using errcode='42501'; end if;
 if p_status not in('approved','rejected') then raise exception 'invalid_review_status' using errcode='22023'; end if;
 select o.* into v_order from public.book_orders o where o.id=p_order_id for update;
 if not found or v_order.status<>'pending' then raise exception 'order_not_pending' using errcode='22023'; end if;
 if p_status='approved' and not exists(select 1 from public.book_delivery_links l where l.book_id=v_order.book_id) then
  raise exception 'delivery_link_not_configured' using errcode='22023';
 end if;
 update public.book_orders set status=p_status,reviewed_by=v_user,reviewed_at=now() where id=p_order_id;
 if v_order.coupon_use_id is not null then update public.book_coupon_uses set state=p_status,updated_at=now() where id=v_order.coupon_use_id; end if;
 if p_status='approved' and v_order.coupon_id is not null then
  update public.reward_ledger set status='redeemed'
  where book_coupon_id=v_order.coupon_id and status='issued';
 end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.submit_book_coupon_order(p_book_id uuid, p_code text, p_payment_proof_path text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_user uuid:=auth.uid();v_book record;v_coupon record;v_use record;v_order record;
 v_used integer;v_original numeric(12,2);v_discount numeric(12,2);v_final numeric(12,2);
 v_existing_rejected boolean:=false;v_resubmitting boolean:=false;
begin
 if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_payment_proof_path is null or p_payment_proof_path !~ ('^'||v_user::text||'/') then raise exception 'invalid_payment_proof_path' using errcode='22023'; end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='book-payment-proofs' and o.name=p_payment_proof_path and o.owner_id=v_user::text)
 then raise exception 'payment_proof_not_owned' using errcode='42501'; end if;
 select b.id,b.price,b.is_free,b.status into v_book from public.books b where b.id=p_book_id;
 if not found or v_book.status<>'published' or v_book.is_free then raise exception 'book_not_eligible' using errcode='22023'; end if;
 select o.* into v_order from public.book_orders o where o.book_id=p_book_id and o.user_id=v_user order by o.created_at desc limit 1 for update;
 if found then
  if v_order.status in('pending','approved') then raise exception 'active_order_exists' using errcode='23505'; end if;
  v_existing_rejected:=v_order.status='rejected';
 end if;
 select c.* into v_coupon from public.book_coupons c where upper(c.code)=upper(btrim(p_code)) for update;
 if not found then raise exception 'coupon_invalid_or_expired' using errcode='22023'; end if;
 if v_coupon.owner_user_id is not null and v_coupon.owner_user_id<>v_user then raise exception 'coupon_invalid_or_expired' using errcode='22023'; end if;
 select u.* into v_use from public.book_coupon_uses u where u.coupon_id=v_coupon.id and u.user_id=v_user and u.book_id=p_book_id for update;
 if not found then raise exception 'apply_coupon_before_submit' using errcode='22023'; end if;
 v_resubmitting:=v_existing_rejected and v_use.submitted_at is not null and v_use.state='rejected' and v_order.coupon_id=v_coupon.id;
 if v_existing_rejected and not v_resubmitting then raise exception 'use_original_coupon_for_resubmission' using errcode='22023'; end if;
 if not v_resubmitting then
  if not v_coupon.is_active or (v_coupon.starts_at is not null and now()<v_coupon.starts_at) or (v_coupon.expires_at is not null and now()>v_coupon.expires_at)
  then raise exception 'coupon_invalid_or_expired' using errcode='22023'; end if;
  if not v_coupon.applies_to_all and not exists(select 1 from public.book_coupon_books cb where cb.coupon_id=v_coupon.id and cb.book_id=p_book_id)
  then raise exception 'coupon_not_applicable_to_book' using errcode='22023'; end if;
  if v_use.submitted_at is not null then raise exception 'coupon_already_submitted' using errcode='23505'; end if;
  if v_use.original_amount<>v_book.price then raise exception 'book_price_changed_reapply_coupon' using errcode='22023'; end if;
  select count(*)::integer into v_used from public.book_coupon_uses u where u.coupon_id=v_coupon.id and u.submitted_at is not null;
  if v_coupon.max_uses is not null and v_used>=v_coupon.max_uses then raise exception 'coupon_usage_limit_reached' using errcode='22023'; end if;
 end if;
 v_original:=v_use.original_amount;v_discount:=v_use.discount_amount;v_final:=v_use.final_amount;
 if v_resubmitting then
  update public.book_orders set amount=v_final,original_amount=v_original,discount_amount=v_discount,coupon_id=v_coupon.id,
   coupon_code_snapshot=v_use.code_snapshot,coupon_use_id=v_use.id,payment_proof_path=p_payment_proof_path,status='pending',
   admin_note='',reviewed_by=null,reviewed_at=null where id=v_order.id returning id into v_order.id;
 else
  insert into public.book_orders(user_id,book_id,amount,original_amount,discount_amount,coupon_id,coupon_code_snapshot,coupon_use_id,payment_proof_path,status)
  values(v_user,p_book_id,v_final,v_original,v_discount,v_coupon.id,v_use.code_snapshot,v_use.id,p_payment_proof_path,'pending') returning id into v_order.id;
 end if;
 update public.book_coupon_uses set order_id=v_order.id,state='submitted',submitted_at=coalesce(submitted_at,now()),updated_at=now() where id=v_use.id;
 return v_order.id;
end;
$function$
;

revoke execute on function public.issue_reward_coupon(uuid,text,text,numeric,integer,text,uuid[]) from public,anon,authenticated; grant execute on function public.issue_reward_coupon(uuid,text,text,numeric,integer,text,uuid[]) to postgres;