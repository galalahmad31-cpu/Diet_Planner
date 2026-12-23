import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const quickHtml = readFileSync(new URL("../../quickcalc.html", import.meta.url), "utf8");
const quickJs = readFileSync(new URL("../../js/quickcalc.js", import.meta.url), "utf8");
const patientHtml = readFileSync(new URL("../../patient-profile.html", import.meta.url), "utf8");
const patientJs = readFileSync(new URL("../../js/patient-energy-calculator.js", import.meta.url), "utf8");
const shared = readFileSync(new URL("../../js/energy-equations.js", import.meta.url), "utf8");

test("quick calories calculator is frontend-only and loads shared equation logic", () => {
  assert.match(quickHtml, /id="qc-calories-content"/);
  assert.match(quickHtml, /js\/energy-equations\.js/);
  assert.match(quickHtml, /js\/quickcalc\.js/);
  assert.doesNotMatch(quickHtml, /supabaseClient|from\(['"]patients/);
});

test("quick calculator exposes equation, demographics, activity and stress inputs", () => {
  for (const id of ["qc-energy-gender", "qc-energy-age", "qc-energy-weight", "qc-energy-height", "qc-energy-activity", "qc-energy-stress"]) {
    assert.match(quickHtml, new RegExp('id="' + id + '"'));
  }
  assert.match(quickJs, /calculateQuickCalories/);
  assert.match(quickJs, /data-energy-equation/);
});

test("patient profile and quick calculator share one Schofield and Mifflin implementation", () => {
  assert.match(patientHtml, /js\/energy-equations\.js/);
  assert.match(patientJs, /window\.DPEnergyEquations\?\.schofieldBMR/);
  assert.match(shared, /function schofieldBMR/);
  assert.match(shared, /function calculateBMR/);
  assert.match(shared, /6\.25 \* height/);
});

test("Schofield height is not required and Mifflin height is required", () => {
  assert.match(quickJs, /equation !== 'mifflin'/);
  assert.match(shared, /Mifflin-St Jeor تتطلب طولًا صحيحًا/);
});
