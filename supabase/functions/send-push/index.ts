import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import webpush from "npm:web-push@3.6.7";

type PushConfig = { vapid_public_key: string; vapid_private_key: string; vapid_subject: string; webhook_secret: string };

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

function getSecretKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const value = JSON.parse(raw)?.default;
      if (typeof value === "string" && value) return value;
    } catch { /* use legacy injected key below */ }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("Supabase server secret is not available.");
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const suppliedSecret = request.headers.get("x-dp-push-secret") || "";
  if (!suppliedSecret) return new Response("Unauthorized", { status: 401 });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!supabaseUrl) return new Response("Server configuration error", { status: 500 });
  const admin = createClient(supabaseUrl, getSecretKey(), { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: configRows, error: configError } = await admin.rpc("get_push_config");
  if (configError) {
    console.error("Push configuration lookup failed:", configError.message);
    return new Response("Push configuration unavailable", { status: 503 });
  }
  const config = (Array.isArray(configRows) ? configRows[0] : configRows) as PushConfig | null;
  if (!config?.webhook_secret || !constantTimeEqual(suppliedSecret, config.webhook_secret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  let body: { notification_id?: string };
  try { body = await request.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }
  const notificationId = body?.notification_id || "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(notificationId)) {
    return new Response("Invalid notification id", { status: 400 });
  }

  const { data: notification, error: notificationError } = await admin
    .from("notifications")
    .select("id,recipient_id,event_type,patient_id,actor_id")
    .eq("id", notificationId)
    .maybeSingle();
  if (notificationError) {
    console.error("Notification lookup failed:", notificationError.message);
    return new Response("Notification lookup failed", { status: 500 });
  }
  if (!notification) return new Response("Notification not found", { status: 404 });

  const { data: subscriptions, error: subscriptionsError } = await admin
    .from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", notification.recipient_id);
  if (subscriptionsError) {
    console.error("Subscription lookup failed:", subscriptionsError.message);
    return new Response("Subscription lookup failed", { status: 500 });
  }
  if (!subscriptions?.length) return Response.json({ sent: 0, reason: "no_subscriptions" });

  webpush.setVapidDetails(config.vapid_subject, config.vapid_public_key, config.vapid_private_key);
  // Lock-screen content is generic: no patient names, diagnoses, messages, or plan details.
  const payload = JSON.stringify({
    title: "Diet Planner",
    body: "لديك إشعار جديد. افتح التطبيق لمراجعته.",
    data: {
      notification_id: notification.id,
      url: `notifications.html?notification_id=${encodeURIComponent(notification.id)}`
    }
  });

  let sent = 0;
  let removed = 0;
  for (const item of subscriptions) {
    try {
      await webpush.sendNotification(
        { endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth } },
        payload,
        { TTL: 3600 }
      );
      sent++;
    } catch (error) {
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        const { error: deleteError } = await admin.from("push_subscriptions").delete().eq("id", item.id);
        if (!deleteError) removed++;
      } else {
        console.error("Push delivery failed:", statusCode || "unknown");
      }
    }
  }
  return Response.json({ sent, removed });
});
