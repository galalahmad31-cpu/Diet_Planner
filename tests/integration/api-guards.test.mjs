import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const articleHandler = require("../../api/article.js");
const jobHandler = require("../../api/job.js");
const sitemapHandler = require("../../api/sitemap.js");

function mockResponse() {
  return {
    headers: {},
    statusCode: 200,
    body: undefined,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; return this; }
  };
}

test("article endpoint rejects unsupported methods before database access", async () => {
  const res = mockResponse();
  await articleHandler({ method: "POST", query: { id: "not-a-uuid" } }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "GET, HEAD");
});

test("article endpoint rejects malformed identifiers without a database request", async () => {
  const res = mockResponse();
  await articleHandler({ method: "GET", query: { id: "not-a-uuid" } }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.headers["x-robots-tag"], "noindex, nofollow");
});

test("job endpoint rejects malformed identifiers without a database request", async () => {
  const res = mockResponse();
  await jobHandler({ method: "GET", query: { id: "not-a-uuid" } }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.headers["x-robots-tag"], "noindex, nofollow");
});

test("job endpoint rejects unsupported methods before database access", async () => {
  const res = mockResponse();
  await jobHandler({ method: "POST", query: { id: "not-a-uuid" } }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "GET, HEAD");
});

test("sitemap endpoint rejects unsupported methods before database access", async () => {
  const res = mockResponse();
  await sitemapHandler({ method: "POST" }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "GET, HEAD");
});
