import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

async function growthApi() {
  const context = { window: {}, atob: globalThis.atob };
  vm.runInNewContext(await read("../../js/growth-who-data.js"), context);
  vm.runInNewContext(await read("../../js/growth-cdc-data.js"), context);
  vm.runInNewContext(await read("../../js/patient-growth.js"), context);
  return context.window.DietPlannerGrowth;
}

test("WHO 2006 tables are bundled locally and match the published LMS example", async () => {
  const api = await growthApi();
  const result = api.evaluate("wfa", "female", 8.9, 279);
  assert.equal(result.indicator, "wfa");
  assert.ok(Math.abs(result.zScore - 0.5993) < 0.0001);
  assert.ok(Math.abs(result.percentile - 72.55) < 0.02);
  assert.equal(Object.keys((await (async () => {
    const context = { window: {}, atob: globalThis.atob };
    vm.runInNewContext(await read("../../js/growth-who-data.js"), context);
    return context.window.DPWHO2006Data;
  })())).length, 12);
});

test("growth engine calculates chronological age and WHO length-height position correction", async () => {
  const api = await growthApi();
  assert.equal(api.ageInDays("2024-01-01", "2024-01-31"), 30);
  assert.equal(api.correctedLengthHeight({ lengthHeight: 80, position: "standing" }, 365), 80.7);
  assert.equal(api.correctedLengthHeight({ lengthHeight: 80, position: "recumbent" }, 900), 79.3);
  assert.equal(api.correctedLengthHeight({ lengthHeight: 80, position: "" }, 365), null);
});

test("growth indicators use the correct WHO 2006 references and reject out-of-range ages", async () => {
  const api = await growthApi();
  const patient = { birth_date: "2025-01-01", gender: "male" };
  const log = { date: "2025-10-07", weight: 8.9, lengthHeight: 70, position: "recumbent", headCircumference: 44 };
  for (const indicator of ["wfa", "lhfa", "bfa", "hcfa"]) {
    const result = api.indicatorValue(indicator, log, patient);
    assert.ok(result && Number.isFinite(result.zScore), indicator + " should return a finite z-score");
    assert.ok(result.percentile > 0 && result.percentile < 100, indicator + " should return a percentile");
  }
  const size = api.weightForLengthHeight(log, patient);
  assert.ok(size && Number.isFinite(size.zScore));
  assert.throws(() => api.evaluate("wfa", "male", 10, 2000), /outside the published WHO reference range/);
  assert.throws(() => api.evaluate("wfa", "unknown", 10, 365), /unavailable/);
});

test("extreme weight scores use a finite restricted LMS result", async () => {
  const api = await growthApi();
  const low = api.evaluate("wfa", "male", 0.5, 365);
  const high = api.evaluate("wfa", "male", 25, 365);
  assert.ok(Number.isFinite(low.zScore) && low.zScore < -3);
  assert.ok(Number.isFinite(high.zScore) && high.zScore > 3);
  assert.equal(low.percentile, null);
  assert.equal(high.percentile, null);
  assert.equal(low.flagged, true);
  assert.equal(high.flagged, true);
});

test("growth chart is integrated with the existing weight_logs source, without a duplicate measurements table", async () => {
  const [html, profile, portal, table, migration, rangeMigration] = await Promise.all([
    read("../../patient-profile.html"),
    read("../../js/patient-profile.js"),
    read("../../js/patient-portal.js"),
    read("../../js/weight-logs-table.js"),
    read("../../supabase/migrations/20261213130309_add_growth_measurements_to_weight_logs.sql"),
    read("../../supabase/migrations/20261213131104_refine_growth_measurement_ranges.sql")
  ]);
  assert.equal((html.match(/id="patientGrowthChart"/g) || []).length, 1);
  assert.ok(html.includes("js/growth-who-data.js?v=20261213-who-2006-lms-v1"));
  assert.ok(html.includes("js/growth-cdc-data.js?v=20261213-cdc-2000-lms-v1"));
  assert.ok(html.includes("js/patient-growth.js?v=20261213-who-cdc-growth-engine-v6"));
  assert.ok(profile.includes("window.DietPlannerGrowth?.render?."));
  assert.ok(profile.includes("length_height_cm,measurement_position,head_circumference_cm"));
  assert.ok(profile.includes("head_circumference_cm: payload.headCircumference"));
  assert.ok(portal.includes("length_height_cm: value.lengthHeight"));
  assert.ok(portal.includes("head_circumference_cm: value.headCircumference"));
  assert.ok(table.includes('data-field="lengthHeight"'));
  assert.ok(table.includes('data-field="headCircumference"'));
  assert.ok(table.includes('min="38" max="150"'));
  assert.ok(table.includes('min="25" max="64"'));
  assert.ok(profile.includes("payload.lengthHeight < 38") && profile.includes("payload.lengthHeight > 150"));
  assert.ok(portal.includes("value.headCircumference < 25") && portal.includes("value.headCircumference > 64"));
  assert.ok(migration.includes("alter table public.weight_logs"));
  assert.ok(migration.includes("add column if not exists length_height_cm"));
  assert.ok(migration.includes("add column if not exists head_circumference_cm"));
  assert.ok(!migration.toLowerCase().includes("create table"));
  assert.ok(rangeMigration.includes("between 38 and 150"));
  assert.ok(rangeMigration.includes("between 25 and 64"));
  assert.ok(!rangeMigration.toLowerCase().includes("create table"));
});

test("growth references switch at 24 months without mixing WHO and CDC measurement points", async () => {
  const engine = await read("../../js/patient-growth.js");
  assert.ok(engine.includes("const MAX_WHO_AGE_DAYS = 730"));
  assert.ok(engine.includes("Math.min(table.start + table.step * (table.lms.length - 1), MAX_WHO_AGE_DAYS)"));
  assert.ok(engine.includes("const MIN_CDC_AGE_MONTHS = 24"));
  assert.ok(engine.includes("CDC 2000"));
  assert.ok(engine.includes("WHO 2006"));
  assert.ok(engine.includes("completedAgeYears(birth, localTodayDate()) >= 19"));
  assert.ok(engine.includes("cdcChartMarkup(active, sex, patient, valid)"));
  assert.ok(engine.includes("age >= 731 && age / MONTH_DAYS <= MAX_CDC_AGE_MONTHS"));
  assert.ok(engine.includes("patient.born_at_term === true"));
  assert.ok(!engine.includes("data-growth-term-confirm"));
  assert.ok(engine.includes("حدد حالة عمر الحمل عند الولادة من تبويب البيانات"));
  assert.ok(engine.includes("لا يتوفر مرجع نمو للمبتسرين في النظام حاليًا."));
});

test("CDC 2000 LMS tables are complete, ordered, sex-specific and never extrapolated", async () => {
  const context = { window: {}, atob: globalThis.atob };
  vm.runInNewContext(await read("../../js/growth-cdc-data.js"), context);
  const data = context.window.DPCCDC2000Data;
  assert.deepEqual(Object.keys(data).sort(), ["bmi", "stature", "weight"]);
  assert.ok(Object.isFrozen(data) && Object.isFrozen(data.weight) && Object.isFrozen(data.weight.male));
  for (const key of Object.keys(data)) {
    for (const sex of ["male", "female"]) {
      const rows = data[key][sex];
      assert.ok(rows.length >= 218);
      assert.equal(rows[0][0], 24);
      assert.ok(rows.at(-1)[0] >= 240);
      assert.equal(new Set(rows.map(row => row[0])).size, rows.length);
      assert.ok(rows.every((row, i) => row.length === 4 && row[2] > 0 && row[3] > 0 && (!i || row[0] > rows[i - 1][0])));
    }
  }
  const api = await growthApi();
  const result = api.evaluateCdc("wfa", "male", data.weight.male[0][2], 24);
  assert.ok(Math.abs(result.zScore) < 1e-10);
  assert.equal(result.reference, "CDC 2000");
  assert.throws(() => api.evaluateCdc("wfa", "male", 12, 23.9), /outside the published CDC/);
  assert.throws(() => api.evaluateCdc("hcfa", "male", 48, 24), /unavailable/);
  assert.throws(() => api.evaluateCdc("wfa", "male", 12, 228.1), /outside the published CDC/);
});

test("growth indicators select CDC from age 24 months and WHO below the transition", async () => {
  const api = await growthApi();
  const patient = { birth_date: "2023-01-01", gender: "male" };
  const underTwo = { date: "2024-12-31", weight: 12, lengthHeight: 85, position: "standing", headCircumference: 48 };
  const overTwo = { date: "2025-01-02", weight: 12.2, lengthHeight: 87, position: "standing", headCircumference: 48 };
  assert.equal(api.indicatorValue("wfa", underTwo, patient).reference, undefined);
  assert.equal(api.indicatorValue("wfa", overTwo, patient).reference, "CDC 2000");
  assert.equal(api.indicatorValue("hcfa", overTwo, patient), null);
  assert.equal(api.weightForLengthHeight(overTwo, patient), null);
});


test("WHO growth display reads persisted birth-term status without an in-chart confirmation", async () => {
  const api = await growthApi();
  const makeContainer = () => ({ dataset: {}, hidden: false, innerHTML: "", querySelector: () => null, addEventListener: () => {} });
  const base = { birth_date: "2025-01-01", gender: "male" };
  const unknown = makeContainer();
  api.render(unknown, { ...base, born_at_term: null }, []);
  assert.ok(unknown.innerHTML.includes("حدد حالة عمر الحمل عند الولادة من تبويب البيانات"));
  assert.ok(!unknown.innerHTML.includes("growth-result-summary"));
  assert.ok(!unknown.innerHTML.includes("data-growth-term-confirm"));
  const preterm = makeContainer();
  api.render(preterm, { ...base, born_at_term: false }, []);
  assert.ok(preterm.innerHTML.includes("لا يتوفر مرجع نمو للمبتسرين في النظام حاليًا."));
  assert.ok(!preterm.innerHTML.includes("growth-result-summary"));
  const term = makeContainer();
  api.render(term, { ...base, born_at_term: true }, []);
  assert.ok(term.innerHTML.includes("WHO Child Growth Standards 2006"));
  assert.ok(!term.innerHTML.includes("growth-reference-note"));
});

test("birth-term status is loaded and saved through the secured patient profile workflow", async () => {
  const profile = await read("../../js/patient-profile.js");
  const html = await read("../../patient-profile.html");
  const migration = await read("../../supabase/migrations/20261213145212_patient_birth_term_status.sql");
  assert.ok(html.includes('id="bornAtTermInput"'));
  assert.ok(profile.includes("birth_date,born_at_term,age"));
  assert.ok(profile.includes("$('bornAtTermInput').value = patient.born_at_term === true"));
  assert.ok(profile.includes("'bornAtTermInput'"));
  assert.ok(profile.includes("p_born_at_term: bornAtTerm"));
  assert.ok(migration.includes("ADD COLUMN IF NOT EXISTS born_at_term boolean"));
  assert.ok(migration.includes("'born_at_term', patient_row.born_at_term"));
  assert.ok(migration.includes("p_born_at_term boolean"));
  assert.ok(migration.includes("Keep six-argument callers working"));
});

test("patient profile save refreshes growth chart from already-loaded measurements", async () => {
  const profile = await read("../../js/patient-profile.js");
  const start = profile.indexOf("async function saveAllPatientData");
  const end = profile.indexOf("function showPatientProfileSuccess", start);
  const saveFlow = profile.slice(start, end);
  assert.ok(saveFlow.includes("if (measurementState.loaded) renderMeasurements();"));
  assert.ok(saveFlow.indexOf("fillPatientData();") < saveFlow.indexOf("renderMeasurements();"));
  assert.ok(saveFlow.indexOf("renderMeasurements();") < saveFlow.indexOf("setEditing(false);"));
});

test("completed age years uses calendar birthdays rather than a fixed 365-day approximation", async () => {
  const api = await growthApi();
  assert.equal(api.completedAgeYears("2000-02-29", "2019-02-28"), 18);
  assert.equal(api.completedAgeYears("2000-02-29", "2019-03-01"), 19);
});

test("growth indicator UI uses one dropdown and exposes weight-for-length/height independently", async () => {
  const engine = await read("../../js/patient-growth.js");
  const css = await read("../../css/patient-growth.css");
  assert.ok(engine.includes('id: "wflh", label: "الوزن بالنسبة للطول / الارتفاع"'));
  assert.ok(engine.includes('id="growthIndicatorSelect"'));
  assert.ok(!engine.includes(">مؤشر النمو</label>"));
  assert.ok(!engine.includes("growth-chart-title"));
  assert.ok(!css.includes(".growth-chart-title"));
  assert.ok(!engine.includes('data-growth-indicator='));
  assert.ok(engine.includes('function sizeChartMarkup'));
  assert.ok(engine.includes('if (indicator === "wflh") return weightForLengthHeight(log, patient);'));
  assert.ok(css.includes(".growth-indicator-select"));
  assert.ok(!css.includes(".growth-indicators"));
});

test("weight-for-length is restricted to under 24 months; older children use CDC BMI-for-age", async () => {
  const api = await growthApi();
  const patient = { birth_date: "2023-01-01", gender: "male" };
  const underTwo = { date: "2024-12-31", weight: 12, lengthHeight: 85, position: "standing" };
  const overTwo = { date: "2025-06-01", weight: 14, lengthHeight: 95, position: "standing" };
  const first = api.weightForLengthHeight(underTwo, patient);
  assert.ok(first && Number.isFinite(first.zScore));
  assert.equal(first.indicator, "wfl");
  assert.equal(api.weightForLengthHeight(overTwo, patient), null);
  assert.equal(api.indicatorValue("bfa", overTwo, patient).reference, "CDC 2000");
});
