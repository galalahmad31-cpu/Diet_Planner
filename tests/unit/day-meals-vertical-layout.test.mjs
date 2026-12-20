import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("day meals use a side navigation and one active editor on wide screens, then stack on narrow screens", async () => {
  const css = await readFile(join(process.cwd(), "css/diet-plan.css"), "utf8");
  const js = await readFile(join(process.cwd(), "js/visit-diet-plan.js"), "utf8");
  const workspace = ".visit-main-shell .embedded-diet-plan #daysContainer .day-meals-workspace";
  const navigation = ".visit-main-shell .embedded-diet-plan #daysContainer .day-meal-navigation";
  const editor = ".visit-main-shell .embedded-diet-plan #daysContainer .day-meal-editor-panel";
  assert.ok(css.includes(workspace + "{display:grid;grid-template-columns:minmax(220px,28%) minmax(0,1fr)"));
  assert.ok(css.includes(navigation + "{display:grid;"));
  assert.ok(css.includes(editor + "{min-width:0;"));
  assert.match(css, /@media\(max-width:1100px\)[\s\S]*?\.day-meals-workspace\{grid-template-columns:minmax\(0,1fr\)\}/);
  assert.match(js, /class="day-meal-nav-item/);
  assert.match(js, /class="day-meal-editor"/);
  assert.match(js, /function selectMeal\(dayId,mealId\)/);
  assert.doesNotMatch(js, /day-meal-accordion|day-meal-heading/);
  assert.match(js, /class="meal-more-menu"/);
});
