-- Coupon notifications are revision-scoped. Editing an existing coupon can create a fresh
-- ordinary offer notification without creating a second coupon or duplicating one save.
create or replace function private.dispatch_coupon_offer(
 p_coupon_kind text,p_coupon_id uuid,p_revision text
) returns integer
language plpgsql security definer set search_path=''
as $$
declare
 v_code text; v_active boolean; v_starts timestamptz; v_expires timestamptz;
 v_owner uuid; v_max_uses integer; v_used integer:=0;
 v_rule public.coupon_audience_rules%rowtype; v_ids uuid[]; v_base_key text;
begin
 if p_coupon_kind not in ('book','subscription') or p_coupon_id is null
   or nullif(p_revision,'') is null then return 0; end if;
 v_base_key:='promotion:coupon:'||p_coupon_kind||':'||p_coupon_id::text;

 if p_coupon_kind='book' then
  select c.code,c.is_active,c.starts_at,c.expires_at,c.owner_user_id,c.max_uses
   into v_code,v_active,v_starts,v_expires,v_owner,v_max_uses
  from public.book_coupons c where c.id=p_coupon_id;
  if not found then return 0; end if;
  select count(*)::integer into v_used from public.book_coupon_uses u
   where u.coupon_id=p_coupon_id and u.submitted_at is not null;
 else
  select c.code,c.is_active,c.starts_at,c.expires_at,c.owner_user_id,c.max_uses
   into v_code,v_active,v_starts,v_expires,v_owner,v_max_uses
  from public.subscription_coupons c where c.id=p_coupon_id;
  if not found then return 0; end if;
  select count(*)::integer into v_used from public.subscription_coupon_uses u
   join public.subscriptions s on s.id=u.subscription_id
   where u.coupon_id=p_coupon_id and s.status in ('pending','paid');
 end if;

 if not coalesce(v_active,false) or v_owner is not null
   or (v_starts is not null and v_starts>now())
   or (v_expires is not null and v_expires<=now())
   or (v_max_uses is not null and v_used>=v_max_uses) then
  delete from public.notifications n where n.event_type='promotion_offer' and n.read_at is null
   and (n.source_key=v_base_key or n.source_key like v_base_key||':%');
  return 0;
 end if;

 select * into v_rule from public.coupon_audience_rules
 where coupon_kind=p_coupon_kind and coupon_id=p_coupon_id;
 if not found or v_rule.audience_mode='legacy_all' then return 0; end if;

 if v_rule.audience_mode='all_professionals' then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p
  where p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and not (p.id=any(coalesce(v_rule.excluded_user_ids,'{}'::uuid[])));
 else
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_ids
  from public.profiles p
  where p.id=any(coalesce(v_rule.included_user_ids,'{}'::uuid[]))
   and p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and not (p.id=any(coalesce(v_rule.excluded_user_ids,'{}'::uuid[])));
 end if;

 delete from public.notifications n
 where n.event_type='promotion_offer' and n.read_at is null
  and (n.source_key=v_base_key or n.source_key like v_base_key||':%')
  and not (n.recipient_id=any(v_ids));

 return private.dispatch_promotion_notifications(
  'promotion_offer',
  'promotion:coupon:'||p_coupon_kind||':'||p_coupon_id::text||':'||p_revision,
  'عرض جديد متاح لك',
  'تم تخصيص كوبون '||coalesce(v_code,'')||' لك على '||
   case when p_coupon_kind='book' then 'الكتب المدفوعة' else 'باقات الاشتراك' end||
   '. افتح العروض والمكافآت لمعرفة قيمة الخصم والمنتجات المشمولة وشروط الاستخدام.',
  v_ids
 );
end;
$$;
revoke all on function private.dispatch_coupon_offer(text,uuid,text) from public,anon,authenticated;
grant execute on function private.dispatch_coupon_offer(text,uuid,text) to postgres;

-- Existing coupon creation is notified when its audience rule is first inserted.
-- Audience edits are intentionally not notified here: the admin save flow updates the
-- audience first, then updates the coupon row, producing one notification for the final state.
create or replace function private.notify_coupon_audience_change()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_revision text;
begin
 if tg_op<>'INSERT' then return new; end if;
 if new.audience_mode='legacy_all' then return new; end if;
 if new.coupon_kind='book' then
  select coalesce(c.updated_at,c.created_at,clock_timestamp())::text into v_revision
  from public.book_coupons c where c.id=new.coupon_id;
 else
  select coalesce(c.updated_at,c.created_at,clock_timestamp())::text into v_revision
  from public.subscription_coupons c where c.id=new.coupon_id;
 end if;
 if v_revision is not null then
  perform private.dispatch_coupon_offer(new.coupon_kind,new.coupon_id,v_revision);
 end if;
 return new;
end;
$$;
revoke all on function private.notify_coupon_audience_change() from public,anon,authenticated;
drop trigger if exists notify_coupon_audience_change on public.coupon_audience_rules;
create trigger notify_coupon_audience_change
after insert on public.coupon_audience_rules
for each row execute function private.notify_coupon_audience_change();

create or replace function private.notify_coupon_revision()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.updated_at is not distinct from old.updated_at
   and (to_jsonb(new)-'updated_at') is not distinct from (to_jsonb(old)-'updated_at') then
  return new;
 end if;
 perform private.dispatch_coupon_offer(
  case when tg_table_name='book_coupons' then 'book' else 'subscription' end,
  new.id,
  coalesce(new.updated_at,clock_timestamp())::text
 );
 return new;
end;
$$;
revoke all on function private.notify_coupon_revision() from public,anon,authenticated;
drop trigger if exists notify_book_coupon_revision on public.book_coupons;
create trigger notify_book_coupon_revision
after update on public.book_coupons
for each row execute function private.notify_coupon_revision();
drop trigger if exists notify_subscription_coupon_revision on public.subscription_coupons;
create trigger notify_subscription_coupon_revision
after update on public.subscription_coupons
for each row execute function private.notify_coupon_revision();
