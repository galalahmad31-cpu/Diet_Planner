import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [builder, styles, profileStyles, html] = await Promise.all([
  readFile(new URL('../../js/diet-builder.js', import.meta.url), 'utf8'),
  readFile(new URL('../../css/diet-builder.css', import.meta.url), 'utf8'),
  readFile(new URL('../../css/patient-profile.css', import.meta.url), 'utf8'),
  readFile(new URL('../../patient-profile.html', import.meta.url), 'utf8')
]);

test('compact food rows present a clean mobile item card with inline actions', () => {
  assert.match(builder, /class="dpb-food-content"/);
  assert.match(builder, /class="dpb-inline-delete" data-dpb-delete/);
  assert.match(builder, /<td class="dpb-grams"/);
  assert.match(builder, /<td class="dpb-household"/);
  assert.match(builder, /<td class="dpb-notes"/);
  assert.match(builder, /compact\?'إضافة ملاحظة'/);
  assert.match(styles, /grid-template-rows:auto auto auto/);
  assert.match(styles, /\.dpb-table--compact td\.dpb-food\{grid-column:1\/-1;grid-row:1/);
  assert.match(styles, /\.dpb-table--compact td\.dpb-grams\{grid-column:1;grid-row:2/);
  assert.match(styles, /\.dpb-table--compact td\.dpb-household\{grid-column:2;grid-row:2/);
  assert.match(styles, /\.dpb-table--compact td\.dpb-notes\{grid-column:1\/-1;grid-row:3/);
  assert.ok(builder.includes('editable&&!compact?\'<td class="dpb-actions no-print"'));
  assert.doesNotMatch(styles, /grid-template-rows:minmax\(34px,auto\)/);
});

test('patient navigation restores the contained segmented bar and filled active tab', () => {
  assert.match(profileStyles, /\.patient-module-tabs\{[\s\S]*?background:var\(--dp-surface-2\)/);
  assert.match(profileStyles, /html body \.patient-module-tabs>\.patient-module-tab\.is-active\{[^}]*background:var\(--dp-primary\)!important;[^}]*color:#fff!important/);
  assert.match(html, /data-module="plans"/);
  assert.match(html, /id="addPlanButton"/);
  assert.match(html, /id="addExchangePlanButton"/);
  assert.match(html, /id="planWorkspace"/);
});

test('plan chooser groups existing plans and both plan creation actions in a compact dropdown', () => {
  assert.match(html, /class="followup-plan-menu"/);
  const plansPanel = html.slice(html.indexOf('<section id="plansPanel"'), html.indexOf('<section id="nutritionSupportPanel"'));
  assert.doesNotMatch(plansPanel, /الخطط الغذائية|followup-days-heading/);
  assert.match(html, /قائمة الخطط/);
  assert.match(html, /id="visitsList"/);
  assert.match(html, /id="addPlanButton"/);
  assert.match(html, /id="addExchangePlanButton"/);
  assert.match(html, /class="followup-plan-toolbar"/);
  assert.doesNotMatch(html, /followup-plan-create-actions/);
  assert.match(profileStyles, /\.followup-plan-popover\{[^}]*inset-inline:0/);
  assert.match(profileStyles, /\.followup-add-button[^}]*background:var\(--dp-primary\)!important;color:#fff!important/);
});
