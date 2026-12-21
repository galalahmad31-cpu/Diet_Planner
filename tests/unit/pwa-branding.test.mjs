import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const manifest = JSON.parse(read("../../manifest.webmanifest"));
const worker = read("../../service-worker.js");
const brand = read("../../icons/icon-maskable.svg");
const header = read("../../js/app-header.js");
const headerCss = read("../../css/app-header.css");
const landing = read("../../index.html");
const login = read("../../login.html");
const recovery = read("../../forgot-password.html");

test("PWA uses one canonical DP monogram for scalable and maskable icons", () => {
  const vectorIcons = manifest.icons.filter(icon => icon.type === "image/svg+xml");
  assert.equal(vectorIcons.length, 2);
  assert.deepEqual(new Set(vectorIcons.map(icon => icon.src)), new Set(["/icons/icon-maskable.svg"]));
  assert.ok(manifest.icons.some(icon => icon.src === "/icons/icon-192.png" && icon.sizes === "192x192"));
  assert.ok(manifest.shortcuts.every(shortcut => shortcut.icons.every(icon => icon.src === "/icons/icon-maskable.svg")));
  assert.match(brand, /#20383D/i);
  assert.match(brand, /#DCE8E1/i);
  assert.match(brand, /M112 104 H268/);
  assert.doesNotMatch(brand, /leaf|087F6B/i);
  assert.equal(manifest.theme_color, "#20383D");
  assert.equal(manifest.background_color, "#20383D");
});

test("shared header, landing and authentication use the same canonical brand asset", () => {
  assert.match(header, /icons\/icon-maskable\.svg/);
  assert.match(landing, /icons\/icon-maskable\.svg/);
  assert.match(login, /icons\/icon-maskable\.svg/g);
  assert.match(recovery, /icons\/icon-maskable\.svg/);
  assert.doesNotMatch(header, /fa-solid fa-leaf/);
  assert.doesNotMatch(login, /auth-brand-logo"><i class="fa-solid fa-leaf/);
  assert.doesNotMatch(recovery, /recovery-brand-mark[^<]*<i class="fa-solid fa-leaf/);
  assert.match(headerCss, /\.dp-app-header__logo img/);
});

test("service worker precaches the canonical brand and removes the previous shell cache", () => {
  assert.match(worker, /diet-planner-pwa-shell-v7/);
  assert.match(worker, /icons\/icon-maskable\.svg/);
  assert.doesNotMatch(worker, /icons\/icon-512\.svg|icons\/icon-192\.svg/);
});
