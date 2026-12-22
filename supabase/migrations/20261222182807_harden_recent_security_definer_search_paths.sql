begin;

-- These functions use schema-qualified application objects. An empty search_path
-- prevents object shadowing when they execute with elevated privileges.
alter function public.admin_create_book_coupon(jsonb, uuid[]) set search_path = '';
alter function public.admin_update_book_coupon(uuid, jsonb, uuid[]) set search_path = '';
alter function public.admin_publish_announcement(uuid, text, text, text, text, boolean, integer, timestamptz, boolean) set search_path = '';
alter function public.admin_send_communication_campaign(text, text, text, uuid, uuid[], text, uuid[]) set search_path = '';
alter function public.admin_update_communication_campaign(uuid, text, text) set search_path = '';
alter function public.admin_delete_communication_campaign(uuid) set search_path = '';

commit;
