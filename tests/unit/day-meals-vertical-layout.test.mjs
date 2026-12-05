import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("day details keeps every meal in one vertical column at all viewport widths", async () => {
  const css = await readFile(join(process.cwd(), "css/diet-plan.css"), "utf8");
  const rules = [...css.matchAll(/body \.day-details-content \.day-meals-list\{([^}]*)\}/g)].map(match => match[1]);
  assert.equal(rules.length, 1, "one central day-meals-list rule should control the layout");
  assert.match(rules[0], /display:grid/);
  assert.match(rules[0], /grid-template-columns:minmax\(0,1fr\)/);
  assert.doesNotMatch(css, /day-details-content \.day-meals-list\{[^}]*repeat\(auto-fit/);
  assert.doesNotMatch(css, /day-details-content \.day-meals-list\{[^}]*repeat\(auto-fill/);
});
