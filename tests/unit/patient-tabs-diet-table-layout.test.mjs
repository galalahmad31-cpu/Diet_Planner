import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("patient module tabs fill tablet and desktop navigation width while phones keep swipe tabs", async () => {
  const css = await read("../../css/patient-profile.css");
  const html = await read("../../patient-profile.html");
  assert.ok(html.includes('class="patient-module-tabs"'));
  assert.ok(css.includes(".patient-module-tab{display:inline-flex;flex:1 1 0;"));
  assert.ok(css.includes(".patient-module-tab{flex:0 0 auto;min-height:34px;"));
  assert.ok(css.includes(".patient-module-tabs{display:flex;flex-wrap:nowrap;align-items:center;gap:4px;width:100%;min-width:0;"));
});

test("diet plan table columns use one explicit colgroup and adapt to the available workspace width", async () => {
  const [renderer, styles, html, builderCss] = await Promise.all([
    read("../../js/diet-builder.js"),
    read("../../css/diet-plan.css"),
    read("../../patient-profile.html"),
    read("../../css/diet-builder.css")
  ]);
  assert.ok(renderer.includes("const columnWidths=compact?[36,16,30,18]:(editable?[28,14,28,18,12]:[36,14,29,21])"));
  assert.ok(renderer.includes("const columns="));
  assert.ok(renderer.includes("<colgroup>"));
  assert.ok(renderer.includes("</colgroup>"));
  assert.doesNotMatch(styles, /#daysContainer \.dpb-table(?:-wrap)?(?:--compact)?\{/);
  assert.ok(builderCss.includes(".dpb-table--compact .dpb-household{width:30%;min-width:0;"));
  assert.ok(!builderCss.includes(".dpb-table th:nth-child(1)"));
  assert.ok(html.includes("diet-plan.css?v=20261220-compact-meal-items-v4"));
});

test("the compact food row adapts across phone, tablet and desktop", async () => {
  const [css, profileJs, profileHtml, dietHtml, builder] = await Promise.all([
    read("../../css/diet-builder.css"),
    read("../../js/patient-profile.js"),
    read("../../patient-profile.html"),
    read("../../diet.html"),
    read("../../js/diet-builder.js")
  ]);
  assert.ok(css.includes("grid-template-columns:minmax(0,1fr) 68px 86px 34px 34px"));
  assert.ok(css.includes("@media(min-width:641px)"));
  assert.ok(css.includes("@media(min-width:1101px)"));
  assert.ok(css.includes(".dpb-notes-toggle"));
  assert.ok(css.includes(".dpb-table--compact .dpb-inline-delete"));
  assert.ok(!css.includes("grid-template-rows:auto auto auto"));
  assert.ok(builder.includes("data-dpb-notes-toggle"));
  assert.ok(builder.includes("data-dpb-delete"));
  assert.ok(profileJs.includes("js/diet-builder.js?v=20261221-clinical-meal-rows-v1"));
  assert.ok(profileHtml.includes("diet-builder.css?v=20261221-clinical-meal-rows-v1"));
  assert.ok(dietHtml.includes('href="css/diet-builder.css?v=20261221-clinical-meal-rows-v1"'));
  assert.ok(dietHtml.includes('src="js/diet-builder.js?v=20261221-clinical-meal-rows-v1"'));
});
