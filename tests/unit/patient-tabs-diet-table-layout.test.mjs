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
  assert.ok(renderer.includes("const columnWidths=editable?[31,12,25,20,12]:[36,14,29,21]"));
  assert.ok(renderer.includes("const columns='<colgroup>'+columnWidths.map(width=>'<col style=\"width:'+width+'%\">').join('')+'</colgroup>';"));
  assert.ok(styles.includes(".visit-main-shell .embedded-diet-plan #daysContainer .dpb-table{width:100%;min-width:0;border-collapse:collapse;table-layout:fixed;font-size:10px}"));
  assert.equal(styles.split(".visit-main-shell .embedded-diet-plan #daysContainer .dpb-table{").length - 1, 3);
  assert.match(styles, /@media\(max-width:640px\)[\s\S]*?\.visit-main-shell \.embedded-diet-plan #daysContainer \.dpb-table\{min-width:0\}/);
  assert.ok(!builderCss.includes(".dpb-table th:nth-child(1)"));
  assert.ok(html.includes("diet-plan.css?v=20261220-clinical-workspace-v1"));
});

test("the compact phone table layout and dynamic loader cache keys stay intact", async () => {
  const [css, profileJs, profileHtml, dietHtml] = await Promise.all([
    read("../../css/diet-builder.css"),
    read("../../js/patient-profile.js"),
    read("../../patient-profile.html"),
    read("../../diet.html")
  ]);
  assert.ok(css.includes(".dpb-table--compact{display:block;width:100%;min-width:0;table-layout:fixed"));
  assert.ok(css.includes(".dpb-table--compact thead{display:none}"));
  assert.ok(profileJs.includes("js/diet-builder.js?v=20261207-explicit-table-colgroup-v1"));
  assert.ok(profileHtml.includes("patient-profile.js?v=20261220-clinical-workspace-v1"));
  assert.ok(dietHtml.includes('src="js/diet-builder.js?v=20261207-explicit-table-colgroup-v1"'));
});
