import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, css, js] = await Promise.all([
  readFile(new URL('../../patient-portal.html', import.meta.url), 'utf8'),
  readFile(new URL('../../css/patient-portal.css', import.meta.url), 'utf8'),
  readFile(new URL('../../js/patient-portal.js', import.meta.url), 'utf8')
]);

test('patient personal profile uses a compact semantic account workspace', () => {
  const start = html.indexOf('<section id="portalProfileArea"');
  const end = html.indexOf('</section>', start);
  const section = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  for (const id of ['selfProfileName','selfProfilePhone','selfProfileEmail','selfProfileType','selfProfileMessage','patientSelfProfileForm']) {
    assert.equal((section.match(new RegExp('id="' + id + '"','g')) || []).length, 1, id);
  }
  assert.match(section, /portal-profile-fields/);
  assert.match(section, /portal-profile-readonly/);
  assert.doesNotMatch(section, /portal-home-note|portal-measurement-form|portal-form-grid/);
  assert.match(section, /aria-live="polite"/);
});

test('patient profile layout has one responsive field system with compact mobile stacking', () => {
  assert.match(css, /\.portal-profile-fields\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /@media\\(max-width:600px\\)[\\s\\S]*?\\.portal-profile-fields\\{grid-template-columns:minmax\\(0,1fr\\);/);
  assert.match(css, /\.portal-profile-form-footer \.portal-primary-button\{min-width:180px/);
  assert.match(css, /\.portal-profile-note\{/);
  assert.equal((css.match(/\.portal-profile-fields\{/g) || []).length, 2);
});

test('patient profile retains the existing safe profile update flow', () => {
  assert.match(js, /select\("full_name,email,phone,account_type"\)/);
  assert.match(js, /update\(\{ full_name: fullName, phone: phone \|\| null \}\)/);
  assert.match(js, /selfProfileEmail\)\.textContent/);
  assert.match(js, /selfProfileType\)\.textContent/);
});
