import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("patient module tabs distribute the full tablet and desktop navigation width", async () => {
  const css = await read("../../css/patient-profile.css");
  const html = await read("../../patient-profile.html");
  assert.match(html, /class="patient-module-tabs"/);
  assert.match(css, /\.patient-module-tab\{display:inline-flex;flex:1 1 0;/);
  assert.match(css, /@media\(max-width:680px\)\{\.patient-module-tabs\{[^}]*\}\.patient-module-tab\{flex:0 0 auto;/);
  assert.match(css, /\.patient-module-tabs\{[^}]*width:100%;min-width:0/);
});

test("diet plan table columns have one explicit width source and remain readable on tablets", async () => {
  const [renderer, styles, html] = await Promise.all([
    read("../../js/diet-builder.js"),
    read("../../css/diet-plan.css"),
    read("../../patient-profile.html")
  ]);
  assert.match(renderer, /const columnWidths=editable\?\[31,12,25,20,12\]:\[36,14,29,21\]/);
  assert.match(renderer, /'<colgroup>'+columnWidths\.map\(width=>'<col style="width:'\+width\+'%"\)\.join\(''\)\+'<\/colgroup>'/);
  assert.match(styles, /\.visit-main-shell \.embedded-diet-plan #daysContainer \.dpb-table\{width:100%;min-width:760px;border-collapse:collapse;table-layout:fixed/);
  assert.ok(styles.includes('@media(max-width:640px){\n .visit-main-shell .embedded-diet-plan #daysContainer .dpb-table{min-width:0}'));
  assert.equal(styles.split(".visit-main-shell .embedded-diet-plan #daysContainer .dpb-table{").length - 1, 1);
  assert.match(html, /diet-plan\.css\?v=20261207-day-toolbar-table-columns-v1/);
});

test("the mobile diet table layout remains compact and unchanged", async () => {
  const [css, profileJs, profileHtml, dietHtml] = await Promise.all([\n    read("../../css/diet-builder.css"),\n    read("../../js/patient-profile.js"),\n    read("../../patient-profile.html"),\n    read("../../diet.html")\n  ]);
  assert.match(css, /@media\(max-width:640px\)\{/);
  assert.match(css, /\.dpb-table--compact\{display:block;width:100%;min-width:0;table-layout:fixed/);
  assert.match(css, /\.dpb-table--compact thead\{display:none\}/);
});
