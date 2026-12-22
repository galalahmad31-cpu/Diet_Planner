alter table public.notifications drop constraint if exists notifications_event_type_check;
alter table public.notifications add constraint notifications_event_type_check
check (event_type = any (array[
 'message_received'::text,
 'nutrition_plan_published'::text,
 'calculated_follow_up_today'::text,
 'calculated_follow_up_tomorrow'::text,
 'calculated_subscription'::text,
 'admin_message'::text,
 'admin_book_offer'::text,
 'admin_subscription_offer'::text,
 'promotion_offer'::text,
 'referral_program_enabled'::text,
 'loyalty_program_enabled'::text
]));