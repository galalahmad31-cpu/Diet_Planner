import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("patient measurements use compact responsive summary without changing metric logic", async () => {
  const [html, profile, styles] = await Promise.all([
    read("../../patient-profile.html"),
    read("../../js/patient-profile.js"),
    read("../../css/patient-profile.css")
  ]);
  for (const id of ["weightChangeOverall", "weightChangeRecent", "latestMeasurementBmi"]) {
    assert.equal((html.match(new RegExp('id="' + id + '"', "g")) || []).length, 1);
  }
  assert.match(profile, /function updateMeasurementSummary\(\)/);
  assert.match(profile, /latest\.weight \/ Math\.pow\(heightCm \/ 100, 2\)/);
  assert.match(styles, /#measurementsPanel \.measurement-summary-grid/);
  assert.match(styles, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
});

test("weight history remains a spreadsheet-style table on every screen", async () => {
  const [js, css] = await Promise.all([
    read("../../js/weight-logs-table.js"),
    read("../../css/weight-logs-table.css")
  ]);
  for (const label of ["التاريخ", "الوزن (كجم)", "نسبة الدهون", "ملاحظات المريض"]) {
    assert.ok(js.includes('data-label="' + label + '"'));
  }
  assert.match(css, /#measurementsPanel \.measurements-table\{display:table;width:100%;min-width:1200px/);
  assert.match(css, /#measurementsPanel \.measurements-table thead\{display:table-header-group\}/);
  assert.doesNotMatch(css, /#measurementsPanel \.measurements-table tbody tr\{display:grid/);
  assert.match(css, /\.measurements-table-wrap\{[^}]*overflow-x:auto/);
});

test("lab history remains a spreadsheet-style table on every screen", async () => {
  const [js, css] = await Promise.all([
    read("../../js/patient-lab-results.js"),
    read("../../css/patient-lab-results.css")
  ]);
  for (const label of ["التاريخ", "اسم التحليل", "النتيجة", "الوحدة", "المدى المرجعي", "ملاحظات"]) {
    assert.ok(js.includes('data-label="' + label + '"'));
  }
  assert.match(css, /#measurementsPanel \.lab-table\{display:table;width:100%;min-width:940px/);
  assert.match(css, /#measurementsPanel \.lab-table thead\{display:table-header-group\}/);
  assert.doesNotMatch(css, /#measurementsPanel \.lab-table tbody tr\{display:grid/);
  assert.match(css, /\.lab-table-wrap\{[^}]*overflow:auto/);
});

test("measurement and lab assets use refreshed cache versions", async () => {
  const html = await read("../../patient-profile.html");
  assert.match(html, /weight-logs-table\.css\?v=20261207-measurement-editor-spacing-v1/);
  assert.match(html, /patient-lab-results\.css\?v=20261207-clinical-table-view-v2/);
  assert.match(html, /patient-profile\.css\?v=20261207-equal-module-tabs-v1/);
});


test("measurement editor notes stay compact and action buttons have clear spacing", async () => {
  const [js, css, html] = await Promise.all([
    read("../../js/weight-logs-table.js"),
    read("../../css/weight-logs-table.css"),
    read("../../patient-profile.html")
  ]);
  assert.match(js, /measurement-entry-actions-cell/);
  assert.match(js, /<div class="measurement-entry-actions">/);
  assert.match(css, /\.measurement-entry-row textarea\{[^}]*height:44px;min-height:44px;max-height:44px;resize:none/);
  assert.match(css, /\.measurement-entry-actions\{display:flex;[^}]*gap:8px/);
  assert.match(css, /\.measurement-entry-actions button\{[^}]*flex:0 0 auto;[^}]*min-width:54px/);
  assert.doesNotMatch(css, /\.measurement-entry-actions\{min-width:[^}]*display:flex/);
  assert.match(html, /weight-logs-table\.css\?v=20261207-measurement-editor-spacing-v1/);
  assert.match(html, /weight-logs-table\.js\?v=20261207-measurement-editor-spacing-v1/);
});
