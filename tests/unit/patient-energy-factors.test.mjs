import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../../patient-profile.html", import.meta.url), "utf8");
const calculator = readFileSync(new URL("../../js/patient-energy-calculator.js", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../css/patient-profile.css", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../supabase/migrations/20261221122230_add_patient_energy_stress_factor_and_validate_total_energy.sql", import.meta.url), "utf8");
const demographicsMigration = readFileSync(new URL("../../supabase/migrations/20261221122924_use_patient_profile_demographics_for_energy.sql", import.meta.url), "utf8");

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

test("patient demographics come from the patient record and are not re-entered in the energy form", () => {
  assert.match(html, /id="energyPatientGender"/);
  assert.match(html, /id="energyPatientAge"/);
  assert.match(html, /id="energyPatientHeight"/);
  assert.doesNotMatch(html, /id="energyGender"|id="energyAge"|id="energyHeight"/);
  assert.match(calculator, /data\.gender/);
  assert.match(calculator, /data\.birth_date/);
  assert.match(calculator, /data\.height/);
  assert.match(calculator, /calcPatientDemographics\?\.gender/);
  assert.match(calculator, /calcPatientDemographics\?\.age/);
  assert.match(calculator, /calcPatientDemographics\?\.height/);
  assert.doesNotMatch(calculator, /energy_gender:\s|energy_age:\s|energy_height_cm:\s/);
});

test("missing sex or age is not silently replaced with a default demographic", () => {
  assert.match(calculator, /\['male', 'female'\]\.includes\(gender\)/);
  assert.match(calculator, /بيانات النوع أو تاريخ الميلاد غير مكتملة/);
  assert.match(calculator, /storedAge == null \|\| storedAge === ''/);
});

test("approval RPC reads and locks current patient demographics from the patients table", () => {
  assert.match(demographicsMigration, /patient_row\.gender/);
  assert.match(demographicsMigration, /patient_row\.birth_date/);
  assert.match(demographicsMigration, /patient_row\.height/);
  assert.match(demographicsMigration, /where patient_row\.id = p_patient_id\s+for update/i);
  assert.doesNotMatch(demographicsMigration, /v_gender := p_payload/);
  assert.doesNotMatch(demographicsMigration, /v_age := nullif\(p_payload/);
});
