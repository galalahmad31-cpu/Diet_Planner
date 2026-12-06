import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("day meals use one shared vertical column inside the inline day workspace", async () => {
  const css = await readFile(join(process.cwd(), "css/diet-plan.css"), "utf8");
  const selector = ":is(.visit-main-shell .embedded-diet-plan #daysContainer, .visit-main-shell .embedded-diet-plan #daysContainer .day-active-content) .day-meals-list";
  const marker = selector + "{";
  const start = css.indexOf(marker);
  assert.notEqual(start, -1, "the shared meal-list selector must exist");
  assert.equal(css.indexOf(marker, start + marker.length), -1, "the shared meal-list selector must be defined once");
  const end = css.indexOf("}", start);
  const rule = css.slice(start, end);
  assert.match(rule, /display:grid/);
  assert.match(rule, /grid-template-columns:minmax\(0,1fr\)!important/);
  assert.match(rule, /grid-auto-flow:row!important/);
  assert.match(css, /#daysContainer \.day-active-content \.day-meal-accordion\{grid-column:1\/-1;width:100%;min-width:0/);
  assert.doesNotMatch(css, /body \.day-details-content|body \.day-active-content/);
});
