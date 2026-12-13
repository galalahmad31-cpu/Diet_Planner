import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

async function growthApi() {
  const context = { window: {} };
  vm.runInNewContext(await read("../../js/growth-who-data.js"), context);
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
    const context = { window: {} };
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
  assert.ok(html.includes("js/patient-growth.js?v=20261213-who-growth-engine-v4"));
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

test("unsupported ages and preterm cases are explicitly gated instead of extrapolated", async () => {
  const engine = await read("../../js/patient-growth.js");
  assert.ok(engine.includes("WHO 2007"));
  assert.ok(engine.includes("Fenton غير مضمّن"));
  assert.ok(engine.includes("37 أسبوعًا أو أكثر"));
  assert.ok(engine.includes("todayAge > MAX_WHO_AGE_DAYS"));
  assert.ok(engine.includes("WHO 2006"));
  assert.ok(engine.includes("completedAgeYears(birth, localTodayDate()) >= 19"));
  assert.ok(engine.includes('indicator === "wfa" || indicator === "lhfa" ? [-3, -2, 0, 2, 3]'));
  assert.ok(engine.includes("xPos(731)"));
  assert.ok(engine.includes("percentile: zToPercentile(zScore)"));
  assert.ok(engine.includes("flagged: zScore < flagLimits[0] || zScore > flagLimits[1]"));
});

test("completed age years uses calendar birthdays rather than a fixed 365-day approximation", async () => {
  const api = await growthApi();
  assert.equal(api.completedAgeYears("2000-02-29", "2019-02-28"), 18);
  assert.equal(api.completedAgeYears("2000-02-29", "2019-03-01"), 19);
});
