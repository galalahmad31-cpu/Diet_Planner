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

test("weight history becomes labeled compact records on mobile", async () => {
  const [js, css] = await Promise.all([
    read("../../js/weight-logs-table.js"),
    read("../../css/weight-logs-table.css")
  ]);
  for (const label of ["التاريخ", "الوزن (كجم)", "نسبة الدهون", "ملاحظات المريض"]) {
    assert.ok(js.includes('data-label="' + label + '"'));
  }
  assert.match(css, /#measurementsPanel \.measurements-table\{display:block;width:100%;min-width:0/);
  assert.match(css, /#measurementsPanel \.measurements-table tbody tr\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test("lab history becomes labeled compact records on mobile", async () => {
  const [js, css] = await Promise.all([
    read("../../js/patient-lab-results.js"),
    read("../../css/patient-lab-results.css")
  ]);
  for (const label of ["التاريخ", "اسم التحليل", "النتيجة", "الوحدة", "المدى المرجعي", "ملاحظات"]) {
    assert.ok(js.includes('data-label="' + label + '"'));
  }
  assert.match(css, /#measurementsPanel \.lab-table\{display:block;width:100%;min-width:0/);
  assert.match(css, /#measurementsPanel \.lab-table tbody tr\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test("measurements assets use refreshed cache versions", async () => {
  const html = await read("../../patient-profile.html");
  assert.match(html, /weight-logs-table\.css\?v=20261207-mobile-measurement-cards-v1/);
  assert.match(html, /patient-lab-results\.css\?v=20261207-mobile-lab-cards-v1/);
  assert.match(html, /patient-profile\.css\?v=20261207-restored-segmented-tabs-v1/);
});
