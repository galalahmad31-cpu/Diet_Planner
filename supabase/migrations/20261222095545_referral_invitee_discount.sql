-- Referral invitee benefit: independently configured, one use, seven days from attribution.
alter table public.reward_program_settings
  add column if not exists referral_invitee_discount_percent numeric(5,2) not null default 0,
  add column if not exists referral_invitee_plan_ids uuid[] not null default '{}'::uuid[];

alter table public.reward_program_settings
  add constraint reward_invitee_discount_percent_range
  check (referral_invitee_discount_percent >= 0 and referral_invitee_discount_percent <= 100);

create table if not exists public.referral_invitee_benefits (
  id uuid primary key default gen_random_uuid(),
  attribution_id uuid not null unique references public.referral_attributions(id) on delete cascade,
  referred_user_id uuid not null unique references public.profiles(id) on delete cascade,
  coupon_id uuid not null unique references public.subscription_coupons(id) on delete restrict,
  discount_percent numeric(5,2) not null check (discount_percent > 0 and discount_percent <= 100),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  redeemed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint referral_invitee_benefit_expiry check (expires_at > issued_at)
);

create index if not exists referral_invitee_benefits_expiry_idx
  on public.referral_invitee_benefits(expires_at) where redeemed_at is null;

alter table public.referral_invitee_benefits enable row level security;
drop policy if exists referral_invitee_benefits_select_owner_or_admin on public.referral_invitee_benefits;
create policy referral_invitee_benefits_select_owner_or_admin
  on public.referral_invitee_benefits for select to authenticated
  using (referred_user_id = auth.uid() or public.is_admin());

create or replace function public.admin_update_reward_program(p_settings jsonb)
returns void language plpgsql security definer set search_path to ''
as $function$
declare
 v_master boolean;
 v_referrals boolean;
 v_loyalty boolean;
 v_mode text;
 v_loyalty_mode text;
 v_max integer;
 v_invitee_discount numeric(5,2);
 v_invitee_plans uuid[];
begin
 if not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 v_mode:=coalesce(p_settings->>'audience_mode','all');
 v_loyalty_mode:=coalesce(p_settings->>'loyalty_audience_mode','all');
 if v_mode not in ('all','selected') then raise exception 'Invalid referral audience mode'; end if;
 if v_loyalty_mode not in ('all','selected') then raise exception 'Invalid loyalty audience mode'; end if;
 v_master:=coalesce((p_settings->>'enabled')::boolean,false);
 v_referrals:=coalesce((p_settings->>'referrals_enabled')::boolean,v_master);
 v_loyalty:=coalesce((p_settings->>'loyalty_enabled')::boolean,v_master);
 v_max:=nullif(p_settings->>'max_referrals_per_user','')::integer;
 v_invitee_discount:=coalesce(nullif(p_settings->>'referral_invitee_discount_percent','')::numeric,0);
 v_invitee_plans:=coalesce(array(select distinct jsonb_array_elements_text(coalesce(p_settings->'referral_invitee_plan_ids','[]'::jsonb))::uuid),'{}'::uuid[]);
 if v_max is not null and v_max<1 then raise exception 'Invalid referral limit'; end if;
 if v_invitee_discount<0 or v_invitee_discount>100 then raise exception 'Invalid invitee discount'; end if;
 if cardinality(v_invitee_plans)>0 and exists (
   select 1 from unnest(v_invitee_plans) x(id)
   left join public.subscription_plans p on p.id=x.id
   where p.id is null or not p.is_active or p.is_free_trial or p.price<=0
 ) then raise exception 'Invalid invitee subscription plan'; end if;
 if v_invitee_discount>0 and not v_referrals then
   raise exception 'Enable referrals before configuring an invitee discount';
 end if;
 insert into public.reward_program_settings(id,enabled,referrals_enabled,loyalty_enabled,audience_mode,
  allowed_referrer_ids,max_referrals_per_user,loyalty_audience_mode,loyalty_allowed_user_ids,
  referral_invitee_discount_percent,referral_invitee_plan_ids,updated_by,updated_at)
 values(true,(v_referrals or v_loyalty),v_referrals,v_loyalty,v_mode,
  coalesce(array(select jsonb_array_elements_text(coalesce(p_settings->'allowed_referrer_ids','[]'::jsonb))::uuid),'{}'),
  v_max,v_loyalty_mode,
  coalesce(array(select jsonb_array_elements_text(coalesce(p_settings->'loyalty_allowed_user_ids','[]'::jsonb))::uuid),'{}'),
  v_invitee_discount,v_invitee_plans,auth.uid(),now())
 on conflict(id) do update set enabled=excluded.enabled,referrals_enabled=excluded.referrals_enabled,
  loyalty_enabled=excluded.loyalty_enabled,audience_mode=excluded.audience_mode,
  allowed_referrer_ids=excluded.allowed_referrer_ids,max_referrals_per_user=excluded.max_referrals_per_user,
  loyalty_audience_mode=excluded.loyalty_audience_mode,loyalty_allowed_user_ids=excluded.loyalty_allowed_user_ids,
  referral_invitee_discount_percent=excluded.referral_invitee_discount_percent,
  referral_invitee_plan_ids=excluded.referral_invitee_plan_ids,updated_by=auth.uid(),updated_at=now();
end;
$function$;

create or replace function public.attribute_referral(p_user_id uuid,p_code text,p_created_at timestamptz)
returns boolean language plpgsql security definer set search_path to ''
as $function$
declare
 v_code text:=upper(btrim(coalesce(p_code,'')));
 v_ref public.referral_codes%rowtype;
 v_settings public.reward_program_settings%rowtype;
 v_count integer;
 v_attribution_id uuid;
 v_coupon_id uuid;
 v_coupon_code text;
 v_expires_at timestamptz;
begin
 if p_user_id is null or p_created_at is null or p_created_at<now()-interval '15 minutes'
   or v_code !~ '^[A-Z0-9_-]{4,32}$' then return false; end if;
 if exists(select 1 from public.referral_attributions where referred_user_id=p_user_id)
   or exists(select 1 from public.reward_subscription_events where user_id=p_user_id) then return false; end if;
 select * into v_settings from public.reward_program_settings where id=true;
 if not coalesce(v_settings.enabled,false) or not coalesce(v_settings.referrals_enabled,false) then return false; end if;
 select * into v_ref from public.referral_codes
 where code=v_code and code_type='user' and is_active=true
   and (expires_at is null or expires_at>now()) for update;
 if not found then return false; end if;
 if v_ref.max_referrals is not null then
   select count(*)::integer into v_count from public.referral_attributions where referral_code=v_code;
   if v_count>=v_ref.max_referrals then return false; end if;
 end if;
 if coalesce(v_settings.audience_mode,'all')='selected'
   and (v_ref.owner_user_id is null or not (v_ref.owner_user_id=any(coalesce(v_settings.allowed_referrer_ids,'{}'::uuid[])))) then return false; end if;
 if v_ref.owner_user_id=p_user_id then return false; end if;
 if v_ref.owner_user_id is not null then
   perform pg_advisory_xact_lock(hashtextextended(v_ref.owner_user_id::text,12345));
   if v_settings.max_referrals_per_user is not null then
     select count(*)::integer into v_count from public.referral_attributions where referrer_user_id=v_ref.owner_user_id;
     if v_count>=v_settings.max_referrals_per_user then return false; end if;
   end if;
 end if;
 insert into public.referral_attributions(referrer_user_id,referred_user_id,referral_code)
 values(v_ref.owner_user_id,p_user_id,v_ref.code)
 on conflict(referred_user_id) do nothing
 returning id into v_attribution_id;
 if v_attribution_id is null then return false; end if;

 -- The invitee offer is separate from the referrer's reward and is disabled at 0%.
 if coalesce(v_settings.referral_invitee_discount_percent,0)>0 then
   v_expires_at:=now()+interval '7 days';
   v_coupon_code:='IN'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
   insert into public.subscription_coupons(
     code,title,discount_type,discount_value,starts_at,expires_at,max_uses,is_active,
     created_by,applies_to_all,owner_user_id
   ) values (
     v_coupon_code,'خصم المدعو الجديد','percent',v_settings.referral_invitee_discount_percent,
     now(),v_expires_at,1,true,p_user_id,
     cardinality(coalesce(v_settings.referral_invitee_plan_ids,'{}'::uuid[]))=0,p_user_id
   ) returning id into v_coupon_id;
   if cardinality(coalesce(v_settings.referral_invitee_plan_ids,'{}'::uuid[]))>0 then
     insert into public.subscription_coupon_plans(coupon_id,plan_id)
     select v_coupon_id,x.plan_id from unnest(v_settings.referral_invitee_plan_ids) as x(plan_id);
   end if;
   insert into public.referral_invitee_benefits(
     attribution_id,referred_user_id,coupon_id,discount_percent,issued_at,expires_at
   ) values(v_attribution_id,p_user_id,v_coupon_id,v_settings.referral_invitee_discount_percent,now(),v_expires_at);
 end if;
 return true;
end;
$function$;

revoke all on function public.attribute_referral(uuid,text,timestamp with time zone) from public,anon;
grant execute on function public.attribute_referral(uuid,text,timestamp with time zone) to service_role;

create or replace function public.mark_referral_invitee_benefit_redeemed()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
 if new.status='paid' and new.is_free_trial=false and new.coupon_id is not null
   and (tg_op='INSERT' or old.status is distinct from 'paid') then
   update public.referral_invitee_benefits
   set redeemed_at=coalesce(redeemed_at,now())
   where coupon_id=new.coupon_id and referred_user_id=new.user_id and redeemed_at is null;
 end if;
 return new;
end;
$function$;

drop trigger if exists mark_referral_invitee_benefit_redeemed_trigger on public.subscriptions;
create trigger mark_referral_invitee_benefit_redeemed_trigger
after insert or update of status on public.subscriptions
for each row execute function public.mark_referral_invitee_benefit_redeemed();

create or replace function public.get_my_referral_invitee_benefit()
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid();
 v_result jsonb;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
 select jsonb_build_object(
   'code',c.code,
   'discount_percent',b.discount_percent,
   'expires_at',b.expires_at,
   'coupon_id',c.id
 ) into v_result
 from public.referral_invitee_benefits b
 join public.subscription_coupons c on c.id=b.coupon_id
 where b.referred_user_id=v_user and b.redeemed_at is null
   and b.expires_at>now() and c.is_active=true
   and (c.expires_at is null or c.expires_at>now())
 order by b.issued_at desc limit 1;
 return coalesce(v_result,'null'::jsonb);
end;
$function$;
revoke all on function public.get_my_referral_invitee_benefit() from public,anon;
grant execute on function public.get_my_referral_invitee_benefit() to authenticated;
