import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, css, js] = await Promise.all([
  readFile(new URL('../../nutritionsupport-patient.html', import.meta.url), 'utf8'),
  readFile(new URL('../../css/nutritionsupport-patient.css', import.meta.url), 'utf8'),
  readFile(new URL('../../js/nutritionsupport-patient.js', import.meta.url), 'utf8')
]);

const requiredFieldIds = [
  'cb-weight', 'cb-kcal-kg', 'cb-target-water', 'cb-target-protein',
  'cb-formula-name', 'cb-free-water-pct', 'cb-caloric-density',
  'cb-protein-density', 'cb-fort-instructions', 'cb-init-pct',
  'cb-advance-pct', 'cb-freq-hours', 'tpn-weight', 'tpn-target-energy-kg',
  'tpn-fluid-kg', 'tpn-other-input', 'tpn-enteral-fluid', 'in-prot',
  'in-lipid', 'in-nacl', 'in-kcl', 'in-ca', 'in-mg', 'in-phos',
  'tpn-type-select', 'tpn-infusion-hours', 'mix-target-conc',
  'mix-target-vol', 'monitoring-labs', 'monitoring-clinical', 'monitoring-plan'
];

test('nutrition support navigation and day actions use compact controls', () => {
  assert.match(html, /class="support-tabs nsp-compact-tabs no-print"/);
  assert.match(html, /class="support-tab nsp-compact-tab active"/);
  assert.match(html, /class="support-tab nsp-compact-tab tpn"/);
  assert.match(html, /class="day-edit-toolbar nsp-compact-actions no-print"/);
  assert.match(css, /\.support-tab\{[^}]*min-height:36px/);
  assert.match(css, /\.day-edit-btn,\.day-save-btn\{min-height:30px/);
  assert.doesNotMatch(css, /min-height:46px/);
});

test('EN calculator uses compact semantic sections without breaking its accordion', () => {
  assert.match(html, /class="nsp-en-accordion"/);
  assert.match(html, /class="nsp-en-accordion-trigger"[^>]*aria-controls="en-calories-content"[^>]*aria-expanded="false"/);
  assert.match(html, /class="hidden nsp-en-accordion-content ltr-block" id="en-calories-content"/);
  for (const section of ['nsp-en-requirements', 'nsp-en-formula', 'nsp-en-gap', 'nsp-en-feeding-rate']) {
    assert.match(html, new RegExp('nsp-en-data-card ' + section));
  }
  assert.match(css, /\.nsp-en-accordion-content:not\(\.hidden\)\{display:grid/);
  assert.doesNotMatch(css, /\.nsp-en-accordion-content\{display:grid/);
  assert.match(js, /function toggleENAccordion\(contentId, arrowId\)/);
  assert.match(js, /aria-expanded/);
});

test('EN, TPN, and monitoring field identities remain unchanged', () => {
  for (const id of requiredFieldIds) {
    assert.match(html, new RegExp('id="' + id + '"'), 'missing preserved field: ' + id);
  }
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, new Set(ids).size, 'HTML IDs must remain unique');
});

test('TPN calculator cards and analysis use compact styles while retaining all clinical tables', () => {
  assert.equal((html.match(/nsp-tpn-input-card/g) || []).length, 2);
  assert.equal((html.match(/nsp-tpn-analysis-card/g) || []).length, 2);
  assert.match(css, /\.nsp-tpn-input-card\{[^}]*padding:12px/);
  assert.match(css, /#section-tpn \.table-custom input,#section-tpn \.table-custom select\{min-height:32px/);
  assert.match(html, /id="tpn-rate-display-row"/);
  assert.match(html, /id="res-tpn-total-vol"/);
  assert.match(html, /id="res-osmolarity"/);
});

test('monitoring remains shared between EN and TPN and has compact mobile fields', () => {
  assert.match(html, /class="monitoring-container-shared-en"/);
  assert.match(html, /class="monitoring-container-shared-tpn"/);
  assert.match(html, /id="monitoring-content-actual"/);
  assert.match(js, /document\.querySelector\('\.monitoring-container-shared-en'\)/);
  assert.match(js, /document\.querySelector\('\.monitoring-container-shared-tpn'\)/);
  assert.match(css, /\.nsp-monitoring-grid\{[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.nsp-monitoring-field textarea\{[\s\S]*?min-height:64px/);
  assert.match(css, /\.nsp-monitoring-plan\{grid-column:1\/-1\}/);
  assert.doesNotMatch(css, /\.nsp-monitoring-grid\{grid-template-columns:minmax\(0,1fr\)\}/);
});

test('nutrition support data persistence and calculator controllers remain in the existing JS module', () => {
  assert.match(js, /function calculateCalorieBased\(\)/);
  assert.match(js, /function calculateTPN\(\)/);
  assert.match(js, /function captureDayState\(\)/);
  assert.match(js, /function restoreDayState\(state\)/);
  assert.match(js, /from\('nutrition_support_days'\)/);
  assert.match(js, /\.update\(\{state\}\)/);
  assert.match(js, /\.insert\(\{patient_id:supportPatientId,user_id:supportUserId,day_date:date,state:blank\}\)/);
});

test('compact redesign preserves embedded and print layouts', () => {
  assert.match(css, /html\.nsp-embedded/);
  assert.match(css, /@media print/);
  assert.match(css, /body\.print-en #section-en/);
  assert.match(css, /body\.print-tpn #section-tpn/);
  assert.match(html, /dp-nsp-embed-height/);
});
