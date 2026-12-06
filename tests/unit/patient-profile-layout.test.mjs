import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, css, linkCss, js] = await Promise.all([
  readFile(new URL('../../patient-profile.html', import.meta.url), 'utf8'),
  readFile(new URL('../../css/patient-profile.css', import.meta.url), 'utf8'),
  readFile(new URL('../../css/patient-portal-link.css', import.meta.url), 'utf8'),
  readFile(new URL('../../js/patient-profile.js', import.meta.url), 'utf8')
]);

test('patient profile opens the first real workspace after its patient record loads', () => {
  const reveal = js.indexOf("$('modulesSection')?.classList.remove('hidden');");
  const activate = js.indexOf("activatePatientModule('measurements');", reveal);
  assert.ok(reveal >= 0 && activate > reveal);
  assert.doesNotMatch(js, /activatePatientModule\(null\)/);
  assert.match(html, /id="measurementsPanel"[^>]*role="tabpanel"/);
  assert.match(js, /if \(moduleName === 'measurements'\)\s*\{\s*void loadMeasurements\(\)/);
});

test('patient identity and portal link stay compact on narrow screens', () => {
  const mobile = css.slice(css.indexOf('@media(max-width:680px)'), css.indexOf('/* Numeric values'));
  assert.match(mobile, /\.patient-profile-identity\{display:flex;flex-direction:row/);
  assert.match(mobile, /\.patient-profile-actions\{display:flex;width:auto/);
  assert.match(mobile, /min-height:32px/);
  assert.match(linkCss, /\.patient-portal-invite-toolbar\{display:flex;justify-content:flex-start;margin:0\}/);
  assert.match(linkCss, /\.patient-portal-invite-button\{width:auto;min-height:32px/);
});

test('patient module navigation remains a compact horizontally scrollable strip', () => {
  assert.match(css, /\.patient-module-tabs\{[\s\S]*?overflow-x:auto/);
  assert.match(css, /\.patient-module-tab\{[\s\S]*?min-height:42px/);
  assert.match(css, /@media\(max-width:680px\)[\s\S]*?\.patient-module-tab\{[^}]*min-height:34px/);
});
