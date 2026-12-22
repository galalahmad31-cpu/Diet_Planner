-- Notify only newly added coupon recipients on audience edits.
-- Coupon edits notify the full audience; save order keeps the two events disjoint.
create or replace function private.dispatch_coupon_offer_to_users(
 p_coupon_kind text,p_coupon_id uuid,p_revision text,p_recipient_ids uuid[]
) returns integer
language plpgsql security definer set search_path=''
as $$
declare
 v_code text; v_active boolean; v_starts timestamptz; v_expires timestamptz;
 v_owner uuid; v_max_uses integer; v_used integer:=0; v_ids uuid[];
begin
 if p_coupon_kind not in ('book','subscription') or p_coupon_id is null
   or nullif(p_revision,'') is null or coalesce(cardinality(p_recipient_ids),0)=0 then return 0; end if;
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
   or (v_max_uses is not null and v_used>=v_max_uses) then return 0; end if;
 select coalesce(array_agg(distinct p.id),'{}'::uuid[]) into v_ids
 from public.profiles p
 where p.id=any(p_recipient_ids) and p.account_type='professional'
   and coalesce(p.role,'')<>'admin';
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
revoke all on function private.dispatch_coupon_offer_to_users(text,uuid,text,uuid[]) from public,anon,authenticated;
grant execute on function private.dispatch_coupon_offer_to_users(text,uuid,text,uuid[]) to postgres;

create or replace function private.notify_coupon_audience_change()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
 v_old_ids uuid[]:='{}'::uuid[];
 v_new_ids uuid[]:='{}'::uuid[];
 v_added_ids uuid[]:='{}'::uuid[];
 v_removed_ids uuid[]:='{}'::uuid[];
 v_base_key text;
begin
 if new.audience_mode='legacy_all' then return new; end if;
 if tg_op='INSERT' then
  if new.coupon_kind='book' then
   select coalesce(c.updated_at,c.created_at,clock_timestamp())::text into v_base_key
   from public.book_coupons c where c.id=new.coupon_id;
  else
   select coalesce(c.updated_at,c.created_at,clock_timestamp())::text into v_base_key
   from public.subscription_coupons c where c.id=new.coupon_id;
  end if;
  if v_base_key is not null then
   perform private.dispatch_coupon_offer(new.coupon_kind,new.coupon_id,v_base_key);
  end if;
  return new;
 end if;

 if old.audience_mode='all_professionals' then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_old_ids
  from public.profiles p
  where p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and not (p.id=any(coalesce(old.excluded_user_ids,'{}'::uuid[])));
 else
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_old_ids
  from public.profiles p
  where p.id=any(coalesce(old.included_user_ids,'{}'::uuid[]))
   and p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and not (p.id=any(coalesce(old.excluded_user_ids,'{}'::uuid[])));
 end if;

 if new.audience_mode='all_professionals' then
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_new_ids
  from public.profiles p
  where p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and not (p.id=any(coalesce(new.excluded_user_ids,'{}'::uuid[])));
 else
  select coalesce(array_agg(p.id),'{}'::uuid[]) into v_new_ids
  from public.profiles p
  where p.id=any(coalesce(new.included_user_ids,'{}'::uuid[]))
   and p.account_type='professional' and coalesce(p.role,'')<>'admin'
   and not (p.id=any(coalesce(new.excluded_user_ids,'{}'::uuid[])));
 end if;

 select coalesce(array_agg(x),'{}'::uuid[]) into v_added_ids
 from unnest(v_new_ids) x where not (x=any(v_old_ids));
 select coalesce(array_agg(x),'{}'::uuid[]) into v_removed_ids
 from unnest(v_old_ids) x where not (x=any(v_new_ids));

 v_base_key:='promotion:coupon:'||new.coupon_kind||':'||new.coupon_id::text;
 if cardinality(v_removed_ids)>0 then
  delete from public.notifications n
  where n.event_type='promotion_offer' and n.read_at is null
   and n.recipient_id=any(v_removed_ids)
   and (n.source_key=v_base_key or n.source_key like v_base_key||':%');
 end if;

 if cardinality(v_added_ids)>0 then
  perform private.dispatch_coupon_offer_to_users(
   new.coupon_kind,new.coupon_id,gen_random_uuid()::text,v_added_ids
  );
 end if;
 return new;
end;
$$;
revoke all on function private.notify_coupon_audience_change() from public,anon,authenticated;
drop trigger if exists notify_coupon_audience_change on public.coupon_audience_rules;
create trigger notify_coupon_audience_change
after insert or update on public.coupon_audience_rules
for each row execute function private.notify_coupon_audience_change();

create or replace function private.notify_coupon_revision()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if (to_jsonb(new)-'updated_at') is not distinct from (to_jsonb(old)-'updated_at') then
  return new;
 end if;
 perform private.dispatch_coupon_offer(
  case when tg_table_name='book_coupons' then 'book' else 'subscription' end,
  new.id,
  gen_random_uuid()::text
 );
 return new;
end;
$$;
revoke all on function private.notify_coupon_revision() from public,anon,authenticated;
