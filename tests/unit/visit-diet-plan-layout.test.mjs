import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [editor, styles, profile, html] = await Promise.all([
  readFile(new URL('../../js/visit-diet-plan.js', import.meta.url), 'utf8'),
  readFile(new URL('../../css/diet-plan.css', import.meta.url), 'utf8'),
  readFile(new URL('../../js/patient-profile.js', import.meta.url), 'utf8'),
  readFile(new URL('../../patient-profile.html', import.meta.url), 'utf8')
]);

test('diet plan renders one selected day with a compact, semantic day selector', () => {
  assert.match(editor, /className='day-active-content'/);
  assert.match(editor, /class=\"day-meals-workspace\"/);
  assert.match(editor, /class=\"day-meal-navigation\"/);
  assert.match(editor, /class=\"day-meal-editor-panel\"/);
  assert.match(editor, /function selectMeal\(dayId,mealId\)/);
  assert.match(editor, /selectMeal, selectDayNotes, closeDayDetails/);
  assert.match(editor, /data-day-select/);
  assert.doesNotMatch(editor, /قائمة الأيام/);
  assert.match(editor, /aria-label=\"اختر اليوم\"/);
  assert.match(editor, /className='day-toolbar-row no-print'/);
  assert.match(editor, /openDayDetails\(select\.value\)/);
  assert.match(editor, /container\.innerHTML=renderDayCard\(day,dayIndex\)/);
  assert.doesNotMatch(editor, /day-list-status|day-list-calories|وجبات · .*أصناف/);
  assert.doesNotMatch(editor, /class=\"meal-rename-btn\"/);
  assert.match(editor, /class=\"meal-more-menu\"/);
  assert.match(editor, /class=\"day-more-menu/);
  assert.match(editor, /data-day-notes-select/);
  assert.match(editor, /function selectDayNotes\(dayId\)/);
  assert.match(editor, /class=\"day-notes-editor\"/);
  assert.match(editor, /class=\"day-notes-textarea\"/);
  assert.doesNotMatch(editor, /day-notes-disclosure|day-note-input/);
});

test('day edit, save, duplicate, delete and food workflows remain connected', () => {
  assert.match(editor, /function saveDay\(id\)[\s\S]*?saveDayNow\(id\)/);
  assert.match(editor, /save_nutrition_plan_day/);
  assert.match(editor, /delete_nutrition_plan_day/);
  assert.match(editor, /order\('item_order',\{ascending:true\}\)/);
  assert.match(editor, /function duplicateDay\(id\)/);
  assert.match(editor, /function deleteDay\(id\)/);
  assert.match(editor, /function openFoodModal\(dayId,mealId\)/);
  assert.match(editor, /updateMealItemGrams/);
  assert.match(editor, /updateMealItemNotes/);
  assert.match(editor, /activeDayDetailsId=String\(day\.id\)/);
  assert.match(profile, /window\.dietPlan\.openPlan\(planId, !planId\)/);
  assert.match(html, /id=\"daysContainer\"/);
});

test('diet plan styles have a single compact layout definition without appended override layers', () => {
  assert.equal((styles.match(/Diet-plan editor — single source of layout rules/g)||[]).length, 1);
  assert.ok((styles.match(/#daysContainer \.day-toolbar-row\{/g)||[]).length >= 1);
  assert.ok((styles.match(/#daysContainer \.day-meal-nav-item\{/g)||[]).length >= 1);
  assert.doesNotMatch(styles, /\.dpn-ring\{display:none\}/);
  assert.match(styles, /#daysContainer \.day-toolbar-row\{display:grid;grid-template-columns:minmax\(0,1fr\) auto/);
  assert.match(styles, /#daysContainer \.day-meals-workspace\{display:grid;grid-template-columns:minmax\(220px,28%\) minmax\(0,1fr\)/);
  assert.match(styles, /@media\(max-width:1100px\)[\s\S]*?\.day-meals-workspace\{grid-template-columns:minmax\(0,1fr\)\}/);
  assert.match(styles, /#daysContainer \.day-select-wrap\{display:grid;grid-template-columns:auto minmax\(0,1fr\)/);
  assert.match(styles, /#daysContainer \.day-select-wrap select\{display:block;width:100%;min-width:0/);
  assert.match(styles, /#daysContainer \.visit-diet-actions\{display:flex;flex:0 0 auto/);
  assert.match(styles, /\.day-notes-editor\{display:grid/);
  assert.match(styles, /\.day-notes-textarea\{display:block;width:100%/);
  assert.doesNotMatch(styles, /dpb-table--compact/);
  const builderStyles = await readFile(new URL('../../css/diet-builder.css', import.meta.url), 'utf8');
  assert.ok(builderStyles.includes('.dpb-table--compact{width:100%;min-width:0;table-layout:fixed}'));
  assert.match(builderStyles, /\\.dpb-table--compact\\{width:100%;min-width:0;table-layout:fixed\\}/);
});

test('patient daily summary keeps four visible circular progress indicators on wide screens', async () => {
  const summary = await readFile(new URL('../../css/nutrition-summary.css', import.meta.url), 'utf8');
  const html = await readFile(new URL('../../patient-profile.html', import.meta.url), 'utf8');
  assert.match(summary, /#daysContainer \.dpn-ring\{display:grid;place-items:center/);
  assert.match(summary, /#daysContainer \.dpn-ring-grid\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(summary, /@media\(max-width:640px\)[\s\S]*?\.dpn-ring-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.ok(html.includes('nutrition-summary.css?v=20261220-progress-rings-table-layout-v2'));
});
