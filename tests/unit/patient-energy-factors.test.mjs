import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../../patient-profile.html", import.meta.url), "utf8");
const calculator = readFileSync(new URL("../../js/patient-energy-calculator.js", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../css/patient-profile.css", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../supabase/migrations/20261221150000_add_patient_energy_stress_factor_and_validate_total_energy.sql", import.meta.url), "utf8");

test("activity and stress factors are manually editable numeric inputs", () => {
  assert.match(html, /id="calcActivity" type="number"/);
  assert.match(html, /id="calcStress" type="number"/);
  assert.doesNotMatch(html, /id="calcActivity"><option/);
});

test("total energy is calculated from rounded BMR and both entered factors", () => {
  assert.match(calculator, /const activity = Number\(document\.getElementById\('calcActivity'\)\.value\)/);
  assert.match(calculator, /const stress = Number\(document\.getElementById\('calcStress'\)\.value\)/);
  assert.match(calculator, /const tdee = Math\.round\(roundedBmr \* activity \* stress\)/);
  assert.match(html, /TEE = BMR × Activity Factor × Stress Factor/);
});

test("both factors are restored, invalidated on edit, and persisted through the approval RPC", () => {
  assert.match(calculator, /energy_activity_factor: lastEnergyCalculation\.activity/);
  assert.match(calculator, /energy_stress_factor: lastEnergyCalculation\.stress/);
  assert.match(calculator, /data\.energy_stress_factor \?\? '1'/);
  assert.match(calculator, /'calcActivity', 'calcStress'/);
});

test("database migration persists and validates the stress factor and formula", () => {
  assert.match(migration, /add column if not exists energy_stress_factor numeric not null default 1/i);
  assert.match(migration, /energy_stress_factor = v_stress/);
  assert.match(migration, /v_tdee <> round\(v_bmr \* v_activity \* v_stress\)/);
  assert.match(migration, /private\.can_manage_patient_care\(p_patient_id\)/);
});

test("factor controls and formula note use the shared responsive energy workspace styles", () => {
  assert.match(styles, /\.activity-row input/);
  assert.match(styles, /\.energy-factor-field/);
  assert.match(styles, /\.energy-formula-note/);
  assert.match(styles, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});
