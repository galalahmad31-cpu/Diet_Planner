import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [editor, styles, profile, html] = await Promise.all([
  readFile(new URL('../../js/visit-diet-plan.js', import.meta.url), 'utf8'),
  readFile(new URL('../../css/diet-plan.css', import.meta.url), 'utf8'),
  readFile(new URL('../../js/patient-profile.js', import.meta.url), 'utf8'),
  readFile(new URL('../../patient-profile.html', import.meta.url), 'utf8')
]);

test('diet days use a horizontal selector and render the selected day inline', () => {
  assert.match(editor, /className='day-active-content'/);
  assert.match(editor, /class="day-list-open/);
  assert.doesNotMatch(editor, /day-list-status|day-list-calories|وجبات · .*أصناف/);
  assert.match(editor, /aria-pressed=/);
  assert.match(editor, /renderActiveDayDetails\(\);/);
  assert.match(editor, /container\.innerHTML=renderDayCard\(day,dayIndex\)/);
  assert.doesNotMatch(editor, /dayDetailsModal|day-details-modal|day-details-dialog|aria-haspopup="dialog"/);
  assert.match(styles, /#daysContainer \.day-list\{[\s\S]*?display:flex;[\s\S]*?overflow-x:auto/);
  assert.match(styles, /#daysContainer \.day-active-content/);
});

test('day selection keeps the existing save/edit lifecycle and refreshes selected status', () => {
  assert.doesNotMatch(editor, /day-list-status|day-list-calories|وجبات · .*أصناف/);
  assert.match(editor, /function saveDay\(id\)[\s\S]*?saveDayNow\(id\)/);
  assert.match(editor, /save_nutrition_plan_day/);
  assert.match(editor, /order\('item_order',\{ascending:true\}\)/);
  assert.match(editor, /toggleMealNameEditor/);
  assert.match(editor, /function duplicateDay\(id\)/);
  assert.match(editor, /function deleteDay\(id\)/);
  assert.match(editor, /activeDayDetailsId=String\(day\.id\)/);
  assert.match(profile, /window\.dietPlan\.openPlan\(planId, !planId\)/);
  assert.match(html, /css\/diet-plan\.css\?v=20261207-compact-root-cleanup-v1/);
  assert.match(profile, /js\/visit-diet-plan\.js\?v=20261207-compact-root-cleanup-v1/);
  assert.match(profile, /meta\.textContent = planType;/);
});
