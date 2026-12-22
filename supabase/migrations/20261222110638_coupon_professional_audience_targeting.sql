create table if not exists public.coupon_audience_rules (
  coupon_kind text not null check (coupon_kind in ('book','subscription')),
  coupon_id uuid not null,
  audience_mode text not null check (audience_mode in ('all_professionals','selected','legacy_all')),
  included_user_ids uuid[] not null default '{}',
  excluded_user_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (coupon_kind,coupon_id),
  check (array_position(included_user_ids,null) is null),
  check (array_position(excluded_user_ids,null) is null)
);
alter table public.coupon_audience_rules enable row level security;
drop policy if exists coupon_audience_rules_admin_all on public.coupon_audience_rules;
create policy coupon_audience_rules_admin_all on public.coupon_audience_rules
 for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Existing coupons retain their previous access behavior; only newly configured coupons use professional targeting.
insert into public.coupon_audience_rules(coupon_kind,coupon_id,audience_mode)
select 'subscription',id,'legacy_all' from public.subscription_coupons
on conflict do nothing;
insert into public.coupon_audience_rules(coupon_kind,coupon_id,audience_mode)
select 'book',id,'legacy_all' from public.book_coupons
on conflict do nothing;

create or replace function private.is_coupon_audience_eligible(
 p_coupon_kind text,p_coupon_id uuid,p_user_id uuid
) returns boolean
language plpgsql stable security definer set search_path=''
as $$
declare v_rule public.coupon_audience_rules%rowtype; v_account_type text;
begin
 if p_coupon_kind not in ('book','subscription') or p_coupon_id is null or p_user_id is null then return false; end if;
 select * into v_rule from public.coupon_audience_rules
 where coupon_kind=p_coupon_kind and coupon_id=p_coupon_id;
 if not found then return false; end if;
 if v_rule.audience_mode='legacy_all' then return true; end if;
 select account_type into v_account_type from public.profiles where id=p_user_id;
 if v_account_type is distinct from 'professional' then return false; end if;
 if p_user_id=any(v_rule.excluded_user_ids) then return false; end if;
 if v_rule.audience_mode='all_professionals' then return true; end if;
 return p_user_id=any(v_rule.included_user_ids);
end;
$$;
revoke all on function private.is_coupon_audience_eligible(text,uuid,uuid) from public,anon,authenticated;
grant execute on function private.is_coupon_audience_eligible(text,uuid,uuid) to postgres,service_role;

create or replace function public.admin_save_coupon_audience(
 p_coupon_kind text,p_coupon_id uuid,p_audience_mode text,
 p_included_user_ids uuid[] default '{}',p_excluded_user_ids uuid[] default '{}'
) returns void
language plpgsql security definer set search_path=''
as $$
declare v_ids uuid[]:=coalesce(p_included_user_ids,'{}'::uuid[]);
        v_excluded uuid[]:=coalesce(p_excluded_user_ids,'{}'::uuid[]);
        v_valid integer;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'غير مصرح بتعديل جمهور الكوبون.' using errcode='42501'; end if;
 if p_coupon_kind not in ('book','subscription') or p_coupon_id is null
   or p_audience_mode not in ('all_professionals','selected')
   or array_position(v_ids,null) is not null or array_position(v_excluded,null) is not null
   or cardinality(v_ids)<>(select count(distinct x) from unnest(v_ids) x)
   or cardinality(v_excluded)<>(select count(distinct x) from unnest(v_excluded) x) then
   raise exception 'إعدادات جمهور الكوبون غير صحيحة.' using errcode='22023';
 end if;
 if p_coupon_kind='book' and not exists(select 1 from public.book_coupons where id=p_coupon_id)
   or p_coupon_kind='subscription' and not exists(select 1 from public.subscription_coupons where id=p_coupon_id) then
   raise exception 'الكوبون غير موجود.' using errcode='P0002';
 end if;
 if p_audience_mode='selected' and cardinality(v_ids)=0 then
   raise exception 'اختر مختصًا واحدًا على الأقل.' using errcode='22023';
 end if;
 select count(*)::integer into v_valid from public.profiles
 where id=any(v_ids||v_excluded) and account_type='professional';
 if v_valid<>(select count(distinct x) from unnest(v_ids||v_excluded) x) then
   raise exception 'قائمة الجمهور تحتوي حسابًا غير مختص أو غير موجود.' using errcode='22023';
 end if;
 insert into public.coupon_audience_rules(coupon_kind,coupon_id,audience_mode,included_user_ids,excluded_user_ids,updated_at)
 values(p_coupon_kind,p_coupon_id,p_audience_mode,v_ids,v_excluded,now())
 on conflict(coupon_kind,coupon_id) do update set audience_mode=excluded.audience_mode,
 included_user_ids=excluded.included_user_ids,excluded_user_ids=excluded.excluded_user_ids,updated_at=now();
end;
$$;
revoke all on function public.admin_save_coupon_audience(text,uuid,text,uuid[],uuid[]) from public,anon;
grant execute on function public.admin_save_coupon_audience(text,uuid,text,uuid[],uuid[]) to authenticated;

create or replace function public.get_my_available_coupons()
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_result jsonb;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
 select coalesce(jsonb_agg(item order by item->>'expires_at' nulls last),'[]'::jsonb) into v_result
 from (
  select jsonb_build_object('kind','subscription','id',c.id,'code',c.code,'title',c.title,
   'discount_type',c.discount_type,'discount_value',c.discount_value,'starts_at',c.starts_at,'expires_at',c.expires_at,
   'applies_to_all',c.applies_to_all,'target_items',case when c.applies_to_all then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name)
    from public.subscription_coupon_plans cp join public.subscription_plans p on p.id=cp.plan_id where cp.coupon_id=c.id
   ),'[]'::jsonb) end) item
  from public.subscription_coupons c
  where c.is_active and c.owner_user_id is null
   and (c.starts_at is null or c.starts_at<=now()) and (c.expires_at is null or c.expires_at>now())
   and (c.max_uses is null or (select count(*) from public.subscription_coupon_uses u join public.subscriptions s on s.id=u.subscription_id where u.coupon_id=c.id and s.status in ('pending','paid'))<c.max_uses)
   and private.is_coupon_audience_eligible('subscription',c.id,v_user)
  union all
  select jsonb_build_object('kind','book','id',c.id,'code',c.code,'title',c.title,
   'discount_type',c.discount_type,'discount_value',c.discount_value,'starts_at',c.starts_at,'expires_at',c.expires_at,
   'applies_to_all',c.applies_to_all,'target_items',case when c.applies_to_all then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id',b.id,'name',b.title) order by b.title)
    from public.book_coupon_books cb join public.books b on b.id=cb.book_id where cb.coupon_id=c.id
   ),'[]'::jsonb) end) item
  from public.book_coupons c
  where c.is_active and c.owner_user_id is null
   and (c.starts_at is null or c.starts_at<=now()) and (c.expires_at is null or c.expires_at>now())
   and (c.max_uses is null or (select count(*) from public.book_coupon_uses u where u.coupon_id=c.id and u.submitted_at is not null)<c.max_uses)
   and private.is_coupon_audience_eligible('book',c.id,v_user)
 ) offers;
 return coalesce(v_result,'[]'::jsonb);
end;
$$;
revoke all on function public.get_my_available_coupons() from public,anon;
grant execute on function public.get_my_available_coupons() to authenticated;

create or replace function private.enforce_coupon_audience_on_use()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_kind text; v_coupon_id uuid; v_user_id uuid;
begin
 if tg_table_name='subscription_coupon_uses' then
  v_kind:='subscription';v_coupon_id:=new.coupon_id;v_user_id:=new.user_id;
 else
  v_kind:='book';v_coupon_id:=new.coupon_id;v_user_id:=new.user_id;
 end if;
 if not private.is_coupon_audience_eligible(v_kind,v_coupon_id,v_user_id) then
  raise exception 'هذا الكوبون غير متاح لحسابك.' using errcode='42501';
 end if;
 return new;
end;
$$;
revoke all on function private.enforce_coupon_audience_on_use() from public,anon,authenticated;
drop trigger if exists enforce_subscription_coupon_audience on public.subscription_coupon_uses;
create trigger enforce_subscription_coupon_audience before insert or update of coupon_id,user_id
 on public.subscription_coupon_uses for each row execute function private.enforce_coupon_audience_on_use();
drop trigger if exists enforce_book_coupon_audience on public.book_coupon_uses;
create trigger enforce_book_coupon_audience before insert or update of coupon_id,user_id
 on public.book_coupon_uses for each row execute function private.enforce_coupon_audience_on_use();
