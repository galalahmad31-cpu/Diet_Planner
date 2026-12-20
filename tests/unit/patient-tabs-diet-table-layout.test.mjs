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

test("the compact phone layout keeps quantity, household measure, notes and inline delete", async () => {
  const [css, profileJs, profileHtml, dietHtml] = await Promise.all([
    read("../../css/diet-builder.css"),
    read("../../js/patient-profile.js"),
    read("../../patient-profile.html"),
    read("../../diet.html")
  ]);
  assert.ok(css.includes(".dpb-table--compact{display:block;width:100%;min-width:0;table-layout:auto"));
  assert.ok(css.includes(".dpb-table--compact td.dpb-household::before{content:\"المقياس المنزلي\""));
  assert.ok(css.includes(".dpb-table--compact td.dpb-household{grid-column:2;grid-row:2;"));
  assert.ok(css.includes(".dpb-table--compact td.dpb-food{grid-column:1/-1;grid-row:1;"));
  assert.ok(css.includes(".dpb-table--compact td.dpb-notes{grid-column:1/-1;grid-row:3;"));
  assert.ok(css.includes(".dpb-table--compact .dpb-inline-delete"));
  assert.ok(!css.includes("td:nth-child(3){display:none}"));
  assert.ok(css.includes(".dpb-table--compact colgroup,.dpb-table--compact thead{display:none}"));
  assert.ok(profileJs.includes("js/diet-builder.js?v=20261220-mobile-household-cards-v3"));
  assert.ok(profileHtml.includes("diet-builder.css?v=20261220-compact-meal-items-v4"));
  assert.ok(dietHtml.includes('href="css/diet-builder.css?v=20261220-compact-meal-items-v4"'));
  assert.ok(dietHtml.includes('src="js/diet-builder.js?v=20261220-mobile-household-cards-v3"'));
});
