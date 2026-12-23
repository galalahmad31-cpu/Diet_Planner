import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const dashboard = readFileSync(new URL("../../js/app-dashboard.js", import.meta.url), "utf8");
const header = readFileSync(new URL("../../js/app-header.js", import.meta.url), "utf8");
const page = readFileSync(new URL("../../app.html", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../css/app.css", import.meta.url), "utf8");
const darkStyles = readFileSync(new URL("../../css/dark-theme.css", import.meta.url), "utf8");

test("dashboard syncs the shared notification store and queries unread rows for the signed-in recipient", () => {
  assert.match(dashboard, /DPNotificationStore\?\.sync\?\.\(user\)/);
  assert.match(dashboard, /from\("notifications"\)/);
  assert.match(dashboard, /\.eq\("recipient_id", user\.id\)/);
  assert.match(dashboard, /\.is\("read_at", null\)/);
  assert.match(dashboard, /\.order\("created_at", \{ ascending: false \}\)/);
  assert.match(dashboard, /\.limit\(3\)/);
  assert.match(dashboard, /count: "exact", head: true/);
});

test("unread dashboard notifications receive a semantic new state and label", () => {
  assert.match(dashboard, /item\.read_at/);
  assert.match(dashboard, /is-unread/);
  assert.match(dashboard, /dashboard-notification-unread-label/);
  assert.match(dashboard, /dashboardUnreadCount/);
});

test("calculated notification date logic is not duplicated in the dashboard", () => {
  for (const legacy of ["notificationTodayKey", "notificationAddMonths", "notificationDaysUntil", "buildCalculatedNotificationRows"]) {
    assert.equal(dashboard.includes(legacy), false, legacy + " must remain centralized in the shared notification store");
  }
});

test("header shares notification synchronization and broadcasts count refreshes", () => {
  assert.match(header, /function syncNotificationStore\(/);
  assert.match(header, /notificationSyncPromise/);
  assert.match(header, /await syncNotificationStore\(user, supabase\)/);
  assert.match(header, /dp:notifications-updated/);
});

test("dashboard exposes one unread counter and references the current notification assets", () => {
  assert.match(page, /id="dashboardUnreadCount"/);
  assert.match(page, /app-dashboard\.js\?v=20261223-subscription-plans-entry-v1/);
  assert.match(page, /app\.css\?v=20261221-unread-notification-summary-v1/);
  assert.match(page, /app-header\.js\?v=20261223-responsive-v5/);
  assert.match(page, /dark-theme\.css\?v=20261221-unread-notification-summary-v1/);
});

test("unread styling remains distinct in both light and dark themes", () => {
  assert.match(styles, /\.dashboard-notification-row\.is-unread/);
  assert.match(styles, /\.dashboard-notification-unread-count/);
  assert.match(darkStyles, /\.dashboard-notifications-section \.dashboard-notification-row\.is-unread/);
  assert.match(darkStyles, /\.dashboard-notifications-section \.dashboard-notification-unread-count/);
});
