import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const root = process.cwd();

test("Node runtime is pinned to the supported LTS major", async () => {
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  assert.equal(pkg.engines?.node, "24.x");
  assert.equal((await readFile(join(root, ".nvmrc"), "utf8")).trim(), "24");
});

test("npm install is reproducible and the lockfile matches package.json", async () => {
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
  assert.equal(lock.lockfileVersion, 3);
  assert.equal(lock.packages?.[""]?.name, pkg.name);
  assert.deepEqual(lock.packages?.[""]?.devDependencies, pkg.devDependencies);
});

test("Vercel uses locked installs and clears its unsupported npm cache env key", async () => {
  const config = JSON.parse(await readFile(join(root, "vercel.json"), "utf8"));
  assert.match(config.installCommand, /npm ci/);
  assert.match(config.installCommand, /-u npm_config_cache_dir/);
  assert.match(config.installCommand, /-u NPM_CONFIG_CACHE_DIR/);
  assert.match(config.buildCommand, /-u npm_config_cache_dir/);
  assert.match(config.buildCommand, /-u NPM_CONFIG_CACHE_DIR/);
});

test("all root HTML pages pin the same Supabase UMD version", async () => {
  const names = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".html"))
    .map((entry) => entry.name);
  const unpinned = [];
  const mismatched = [];
  for (const name of names) {
    const html = await readFile(join(root, name), "utf8");
    for (const match of html.matchAll(/@supabase\/supabase-js@([^"'\s]+)/g)) {
      if (!/^\d+\.\d+\.\d+$/.test(match[1])) unpinned.push(name);
      else if (match[1] !== "2.120.0") mismatched.push({ file: name, version: match[1] });
    }
  }
  assert.deepEqual(unpinned, []);
  assert.deepEqual(mismatched, []);
});

test("npm configuration does not contain the unsupported cache-dir setting", async () => {
  const npmrc = await readFile(join(root, ".npmrc"), "utf8");
  assert.doesNotMatch(npmrc, /cache[-_]dir/i);
});

test("Vercel applies defense-in-depth security headers and disables caching for private pages", async () => {
  const config = JSON.parse(await readFile(join(root, "vercel.json"), "utf8"));
  const globalHeaders = config.headers.find((rule) => rule.source === "/(.*)");
  const global = Object.fromEntries((globalHeaders?.headers || []).map((header) => [header.key.toLowerCase(), header.value]));
  assert.match(global["strict-transport-security"], /max-age=63072000; includeSubDomains/);
  assert.equal(global["x-content-type-options"], "nosniff");
  assert.equal(global["x-frame-options"], "SAMEORIGIN");
  assert.match(global["content-security-policy"], /frame-ancestors 'self'/);
  assert.match(global["content-security-policy"], /object-src 'none'/);
  const privatePages = [
    "/app.html", "/profile.html", "/patient-portal.html", "/patient-profile.html",
    "/patient-health.html", "/patient-notifications.html", "/notifications.html",
    "/nutritionsupport-patient.html", "/finance.html", "/communications.html",
    "/professional-directory-manage.html", "/professional-directory-review.html",
    "/patient.html", "/update-password.html", "/forgot-password.html"
  ];
  for (const source of privatePages) {
    const rule = config.headers.find((entry) => entry.source === source);
    assert.ok(rule, `Missing private-page cache rule: ${source}`);
    assert.match(rule.headers.find((header) => header.key.toLowerCase() === "cache-control")?.value || "", /private, no-store/);
  }
});
