-- Allow the same referral milestone for different qualifying plans,
-- while preserving one rule per milestone within each plan (and for legacy global rules).
alter table public.reward_rules
 drop constraint if exists reward_rules_rule_type_threshold_value_key;

create unique index if not exists reward_rules_scope_threshold_unique_idx
 on public.reward_rules (
   rule_type,
   threshold_value,
   coalesce(qualifying_plan_id, '00000000-0000-0000-0000-000000000000'::uuid)
 );

comment on index public.reward_rules_scope_threshold_unique_idx is
 'One reward rule per rule type, milestone and qualifying plan; null plan represents legacy global referral rules and loyalty rules.';
