import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("day meals use one shared vertical column inside the inline day workspace", async () => {
  const css = await readFile(join(process.cwd(), "css/diet-plan.css"), "utf8");
  const selector = ":is(.visit-main-shell .embedded-diet-plan #daysContainer, .visit-main-shell .embedded-diet-plan #daysContainer .day-active-content) .day-meals-list";
  const rules = [...css.matchAll(/:is\(\.visit-main-shell \.embedded-diet-plan #daysContainer, \.visit-main-shell \.embedded-diet-plan #daysContainer \.day-active-content\) \.day-meals-list\{([^}]*)\}/g)].map(match => match[1]);
  assert.equal(rules.length, 1, "the shared meal-list selector must be defined once");
  assert.match(rules[0], /display:grid/);
  assert.match(rules[0], /grid-template-columns:minmax\(0,1fr\)!important/);
  assert.match(rules[0], /grid-auto-flow:row!important/);
  assert.match(css, /#daysContainer \.day-active-content \.day-meal-accordion\{grid-column:1\/-1;width:100%;min-width:0/);
  assert.doesNotMatch(css, /body \.day-details-content|body \.day-active-content/);
  assert.ok(css.includes(selector));
});
