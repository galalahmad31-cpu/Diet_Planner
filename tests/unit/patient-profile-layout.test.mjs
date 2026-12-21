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
  const activate = js.indexOf("activatePatientModule('patient-data');", reveal);
  assert.ok(reveal >= 0 && activate > reveal);
  assert.doesNotMatch(js, /activatePatientModule\(null\)/);
  assert.match(html, /id="patientDataTab"[^>]*data-module="patient-data"/);
  assert.match(html, /id="patientDataPanel"[^>]*role="tabpanel"/);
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
  assert.match(css, /\.patient-module-tabs\{[\s\S]*?background:var\(--dp-surface-2\)/);
  assert.match(css, /\.patient-module-tab\{[\s\S]*?min-height:36px/);
  assert.match(css, /@media\(max-width:680px\)[\s\S]*?\.patient-module-tab\{[^}]*min-height:34px/);
});


test('nutrition plan manager is compact and has no publish or hide workflow', async () => {
  const portalJs = await readFile(new URL('../../js/patient-portal.js', import.meta.url), 'utf8');
  const planCss = css.slice(css.indexOf('.followup-days-list'), css.indexOf('.patient-plan-workspace-panel'));
  assert.doesNotMatch(js, /patient_plan_publications|publish_patient_nutrition_plan|revoke_patient_nutrition_plan|setPatientPlanPublication|نشر للمريض|إخفاء عن المريض/);
  assert.doesNotMatch(portalJs, /get_patient_published_nutrition_plans|منشورة/);
  assert.match(js, /row\.append\(openButton, deleteButton\)/);
  assert.match(planCss, /display:grid;grid-template-columns/);
  assert.doesNotMatch(planCss, /followup-day-publish/);
});


test('patient directory keeps active, archive, and classification controls in one compact row', async () => {
  const html = await readFile(new URL('../../patient.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../../css/patient.css', import.meta.url), 'utf8');
  assert.match(html, /patient-record-views/);
  assert.match(html, /data-record-view="active"/);
  assert.match(html, /data-record-view="archived"/);
  assert.match(html, /<details class="patient-filter-dropdown"/);
  assert.match(html, /تصنيف المرضى/);
  assert.equal((html.match(/data-status-filter=/g) || []).length, 5);
  assert.doesNotMatch(html, /id="patientStats"|patient-stats-note|class="patient-stat(?:\\s|")/);
  assert.match(css, /\.patient-record-views\{[\s\S]*?grid-column:1 \/ -1;[\s\S]*?grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css, /\.patient-record-views\{[\s\S]*?min-width:0;[\s\S]*?box-sizing:border-box/);
  assert.match(html, /<span>تصنيف المرضى<\/span>/);
  assert.doesNotMatch(html, /patientFilterCount|patientFilterLabel/);
  assert.doesNotMatch(css, /patient-filter-trigger-meta/);
  assert.match(css, /\.patient-filter-menu\{/);
  assert.match(css, /var\(--dp-bg\)/);
  assert.doesNotMatch(css, /\.patient-stats|\.patient-stat\{/);
  assert.doesNotMatch(css, /(^|\n)main\s*\{/);
  assert.doesNotMatch(css, /(^|\n)body\s*\{/);
});

test('patient directory classification reuses existing status filters and displays selected count', async () => {
  const js = await readFile(new URL('../../js/patient.js', import.meta.url), 'utf8');
  assert.match(js, /state.statusFilter === 'linked'[\s\S]*?patient.isLinked/);
  assert.match(js, /data-status-filter/);
  assert.match(js, /filterButton\.closest\('details'\)\?\.removeAttribute\('open'\)/);
  assert.match(js, /set_patient_archive_status/);
  assert.match(js, /create_professional_patient/);
  assert.match(js, /data-action="open-patient"/);
  assert.doesNotMatch(js, /patientStats|patient-stats/);
});

test('patient directory assets use a single refreshed version for the redesigned controls', async () => {
  const html = await readFile(new URL('../../patient.html', import.meta.url), 'utf8');
  assert.match(html, /js\/patient\.js\?v=20261206-inline-filter-v2/);
  assert.match(html, /css\/patient\.css\?v=20261206-inline-filter-v2/);
});


test('lab results refresh their controls when professional permissions finish loading', async () => {
  const lab = await readFile(new URL('../../js/patient-lab-results.js', import.meta.url), 'utf8');
  assert.match(lab, /state\.refresh = render/);
  assert.match(lab, /function refreshAccess\(container\)[\s\S]*?state\?\.refresh\?\.\(\)/);
  assert.match(lab, /Object\.freeze\(\{init,refreshAccess\}\)/);
  assert.match(js, /function updateWriteControls\(\)[\s\S]*?DietPlannerLabResults\?\.refreshAccess\?\.\(\$\('patientLabResults'\)\)/);
});

test('patient care subscription fields use one compact two-column grid without nested row wrappers', () => {
  const formStart = html.indexOf('<div id="patientFinanceForm"');
  const formEnd = html.indexOf('</div>', html.indexOf('class="patient-finance-next-follow-up"', formStart));
  const form = html.slice(formStart, formEnd);
  assert.ok(formStart >= 0 && formEnd > formStart);
  assert.doesNotMatch(form, /patient-finance-row/);
  for (const id of ['pfInputStart', 'pfInputMonths', 'pfInputEndDate', 'pfInputAmount', 'pfInputDiscount', 'pfInputDiscountedPreview', 'pfInputPaid', 'pfInputLastVisit', 'pfInputNextFollowUp']) {
    assert.match(form, new RegExp('id="' + id + '"'));
  }
  assert.match(form, /class="patient-finance-next-follow-up"/);
  assert.match(css, /\.patient-finance-fields\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.patient-finance-next-follow-up\{grid-column:1\/-1\}/);
  assert.doesNotMatch(css, /\.patient-finance-row/);
  assert.doesNotMatch(css, /\.patient-finance-fields\{grid-template-columns:1fr/);
  assert.ok(html.includes('css/patient-profile.css?v=20261221-patient-demographics-v1'));
});

test('patient data panel is a compact non-collapsible clinical profile with edit actions below', () => {
  const start = html.indexOf('<section id="patientDataPanel"');
  const end = html.indexOf('</section>\n\n    <section id="patientCarePanel"', start);
  const panel = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(panel, /<details|<summary|patientDataDetails|البيانات الأساسية/);
  assert.match(panel, /class="patient-data-group"[^>]*aria-labelledby="patientPersonalHeading"/);
  assert.match(panel, /class="patient-data-group patient-data-clinical"/);
  assert.ok(panel.indexOf('id="editButton"') > panel.indexOf('id="notesInput"'));
  assert.ok(panel.indexOf('id="saveArea"') > panel.indexOf('id="notesInput"'));
  for (const id of ['nameInput','phoneInput','genderInput','birthDateInput','ageInput','heightInput','diagnosisInput','complaintsInput','notesInput']) {
    assert.equal((panel.match(new RegExp('id="' + id + '"','g')) || []).length, 1, id + ' must remain unique');
  }
  assert.match(js, /patientDataPanel.*classList\.toggle\('is-editing', state\.isEditing\)/);
});

test('active patient module tab uses the restored filled segmented state', () => {
  assert.match(css, /\.patient-module-tab\.is-active\{[\s\S]*?background:var\(--dp-primary\)[\s\S]*?color:var\(--dp-on-primary\)/);
  assert.match(css, /\.patient-module-tab\.is-active>i\{opacity:1\}/);
  assert.doesNotMatch(css, /\.patient-module-tab\.is-active::after/);
});

test('embedded diet day navigation uses one dropdown with add-day and print actions in one row', async () => {
  const dietJs = await readFile(new URL('../../js/visit-diet-plan.js', import.meta.url), 'utf8');
  const dietCss = await readFile(new URL('../../css/diet-plan.css', import.meta.url), 'utf8');
  assert.match(dietJs, /data-day-select/);
  assert.match(dietJs, /data-action="dietPlan\.addNewDay"/);
  assert.match(dietJs, /data-action="dietPlan\.openPrintSettingsModal"/);
  assert.match(dietCss, /\.visit-main-shell \.embedded-diet-plan #daysContainer \.day-toolbar-row\{display:grid;grid-template-columns:minmax\(0,1fr\) auto/);
  assert.doesNotMatch(html, /visit-diet-actions no-print/);
});

test('patient macro percentages remain readable as a labeled row on phones', () => {
  assert.match(css, /@media\(max-width:480px\)[\s\S]*?\.macro-cards\{grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css, /\.macro-percent::before\{[\s\S]*?content:"النسبة"/);
  assert.match(css, /\.macro-grams::before\{[\s\S]*?content:"الكمية"/);
  assert.match(css, /\.macro-percent input\{[\s\S]*?width:46px/);
  assert.match(css, /\.macro-name\{[\s\S]*?grid-column:1/);
  assert.match(html, /patient-profile\.css\?v=20261221-patient-demographics-v1/);
});

test('patient plan dropdown is not clipped by the module panel and scrolls internally', () => {
  assert.match(css, /body\.patient-profile-page #plansPanel\{[\s\S]*?overflow:visible/);
  assert.match(css, /body\.patient-profile-page #plansPanel>\.dashboard-panel\{overflow:visible\}/);
  assert.match(css, /\.followup-plan-popover\{[\s\S]*?box-sizing:border-box[\s\S]*?overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain/);
  assert.match(css, /#visitsList\.followup-days-list\{[\s\S]*?min-height:0/);
});

test('nutrition plan dropdown keeps its state after deletion and renders structured rows', () => {
  assert.match(js, /deleteButton\.addEventListener\('click', \(event\) => \{\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);/);
  assert.match(js, /dp-exchange-plan-deleted'[\s\S]*?if \(menu\) menu\.open = true;[\s\S]*?loadNutritionPlans\(\{ keepMenuOpen: true \}\)/);
  assert.match(js, /const planDate = formatPlanDate\(plan\.start_date\)/);
  assert.match(css, /#visitsList \.followup-day-row\{box-sizing:border-box;display:grid;grid-template-columns:minmax\(0,1fr\) 34px/);
  assert.match(css, /#visitsList \.followup-day-copy\{display:grid;gap:4px;min-width:0/);
  assert.match(css, /\.followup-plan-popover\{[\s\S]*?overflow-x:hidden;overflow-y:auto/);
});

test('mobile meal items use a readable two-line card layout instead of compressed table columns', async () => {
  const builderCss = await readFile(new URL('../../css/diet-builder.css', import.meta.url), 'utf8');
  const mobile = builderCss.slice(builderCss.indexOf('@media(max-width:640px)'), builderCss.indexOf('/* Shared meal controls:'));
  assert.match(mobile, /grid-template-areas:"food grams actions" "household household notes"/);
  assert.match(mobile, /\.dpb-table--compact \.dpb-food-name-ar\{[\s\S]*?white-space:normal/);
  assert.match(mobile, /\.dpb-table--compact td\.dpb-grams input\{[\s\S]*?flex:0 0 58px/);
  assert.match(mobile, /\.dpb-table--compact td\.dpb-actions\{grid-area:actions/);
  assert.match(mobile, /\.dpb-table--compact \.dpb-inline-delete\{/);
  assert.doesNotMatch(mobile, /grid-template-columns:minmax\(0,1fr\) 34px 68px 86px 34px/);
});

test('mobile notes toggle remains visible and its input is interactive when expanded', async () => {
  const builderCss = await readFile(new URL('../../css/diet-builder.css', import.meta.url), 'utf8');
  const mobile = builderCss.slice(builderCss.indexOf('@media(max-width:640px)'), builderCss.indexOf('/* Shared meal controls:'));
  assert.match(mobile, /\.dpb-table--compact \.dpb-notes-toggle\{[\s\S]*?display:inline-flex;visibility:visible;pointer-events:auto/);
  assert.match(mobile, /\.dpb-table--compact tr\.dpb-notes-open td\.dpb-notes input\{[\s\S]*?display:block;visibility:visible;pointer-events:auto/);
  const builder = await readFile(new URL('../../js/diet-builder.js', import.meta.url), 'utf8');
  assert.match(builder, /data-dpb-notes-toggle/);
  assert.match(builder, /row\.classList\.toggle\('dpb-notes-open',!expanded\)/);
});
