import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const migration = read("supabase/migrations/20261221132553_add_secure_web_push_delivery.sql");
const worker = read("service-worker.js");
const client = read("js/push-notifications.js");
const sender = read("supabase/functions/send-push/index.ts");
const notificationsPage = read("notifications.html");
const notificationsClient = read("js/notifications.js");
const patientPortal = read("patient-portal.html");

test("Web Push reuses the existing notifications table and adds one device table", () => {
  assert.match(migration, /create table if not exists public\.push_subscriptions/i);
  assert.doesNotMatch(migration, /create table\s+public\.notifications/i);
  assert.equal((migration.match(/create trigger trg_notifications_dispatch_push/gi) || []).length, 1);
});

test("device subscriptions are protected by owner-scoped RLS policies", () => {
  assert.match(migration, /alter table public\.push_subscriptions enable row level security/i);
  for (const command of ["select", "insert", "update", "delete"]) {
    assert.match(migration, new RegExp("push_subscriptions_owner_" + command, "i"));
  }
  assert.match(migration, /with check \(\(select auth\.uid\(\)\) = user_id\)/i);
});

test("the server validates the private webhook secret and sends generic lock-screen text", () => {
  assert.match(sender, /x-dp-push-secret/);
  assert.match(sender, /constantTimeEqual/);
  assert.match(sender, /webpush\.sendNotification/);
  assert.match(sender, /لديك إشعار جديد/);
  assert.doesNotMatch(sender, /notification\.(?:title|body)|diagnosis|patient_name/i);
});

test("the shared client opts in only after a user action and can unsubscribe", () => {
  assert.match(client, /Notification\.requestPermission\(\)/);
  assert.match(client, /pushManager\.subscribe\(/);
  assert.match(client, /subscription\.unsubscribe\(\)/);
  assert.match(client, /push_subscriptions/);
  assert.match(client, /data-push-settings/);
});

test("the service worker displays pushes and routes clicks back into the app", () => {
  assert.match(worker, /addEventListener\("push"/);
  assert.match(worker, /showNotification/);
  assert.match(worker, /icons\/notification-badge\.svg/);
  assert.match(worker, /addEventListener\("notificationclick"/);
  assert.match(worker, /notifications\.html/);
  assert.match(worker, /diet-planner-notification-\$\{/);
  assert.match(worker, /client\.navigate\(target\)/);
  assert.match(sender, /notification_id: notification\.id/);
  assert.match(sender, /notifications\.html\?notification_id=/);
  assert.match(notificationsClient, /focusPushNotification/);
  assert.match(notificationsClient, /data-notification-card/);
});

test("professional and patient notification areas share one push client", () => {
  assert.match(notificationsPage, /data-push-settings/);
  assert.match(notificationsPage, /js\/push-notifications\.js/);
  assert.match(patientPortal, /data-push-settings/);
  assert.match(patientPortal, /js\/push-notifications\.js/);
});
