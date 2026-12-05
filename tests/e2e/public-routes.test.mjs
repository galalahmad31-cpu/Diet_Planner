import test from "node:test";
import assert from "node:assert/strict";

const baseUrl = process.env.E2E_BASE_URL?.trim();

test("deployed public pages and dynamic route guards respond correctly", {
  skip: !baseUrl ? "Set E2E_BASE_URL to run deployed HTTP smoke tests." : false
}, async () => {
  const base = new URL(baseUrl);
  assert.equal(base.protocol, "https:", "E2E_BASE_URL must use HTTPS");

  for (const path of ["/", "/login.html", "/books.html", "/article.html", "/jobs.html"]) {
    const response = await fetch(new URL(path, base), { redirect: "manual" });
    assert.equal(response.status, 200, `${path} should return HTTP 200`);
    assert.match(response.headers.get("content-type") || "", /text\/html/i);
  }

  for (const path of ["/articles/not-a-uuid", "/jobs/not-a-uuid"]) {
    const response = await fetch(new URL(path, base), { redirect: "manual" });
    assert.equal(response.status, 404, `${path} should reject malformed IDs`);
  }
});
