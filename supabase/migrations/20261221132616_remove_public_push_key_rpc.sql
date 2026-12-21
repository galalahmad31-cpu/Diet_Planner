-- The public VAPID-key RPC is not part of the final design.
-- The public application key is served from js/push-notifications.js.
drop function if exists public.get_push_public_key();
