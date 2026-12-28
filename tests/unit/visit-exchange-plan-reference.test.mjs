import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const [script, patientProfile] = await Promise.all([
  readFile(new URL('../../js/visit-exchange-plan.js', import.meta.url), 'utf8'),
  readFile(new URL('../../js/patient-profile.js', import.meta.url), 'utf8')
]);

test('exchange plan uses the database exchange catalog as its nutrition source', () => {
  assert.match(script, /from\('food_exchanges'\)/);
  assert.match(script, /select\('id,sort_order,group_name,subgroup_name,kcal,carb,protein,fat'\)/);
  assert.doesNotMatch(script, /kcal:60|kcal:25|kcal:115|kcal:80|kcal:45/);
  assert.match(script, /function selectedExchange\(group\)/);
});

test('exchange module parses cleanly and protein ranges preserve their endpoints', () => {
  assert.doesNotThrow(() => new vm.Script(script, { filename: 'visit-exchange-plan.js' }));
  const parseSource = script.match(/function parseProteinRange\(value\)\{[\s\S]*?\n\}/)?.[0];
  const formatSource = script.match(/function formatProteinRange\(min,max,digits=1\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(parseSource);
  assert.ok(formatSource);
  const helpers = vm.runInNewContext(
    parseSource + '\n' + formatSource + '\n({parseProteinRange,formatProteinRange})',
    { rnd: (value, digits = 2) => Number(Number(value).toFixed(digits)) }
  );
  assert.deepEqual({ ...helpers.parseProteinRange('0-3') }, { min: 0, max: 3, mid: 1.5 });
  assert.deepEqual({ ...helpers.parseProteinRange('8') }, { min: 8, max: 8, mid: 8 });
  assert.equal(helpers.formatProteinRange(0, 3, 1), '0–3');
  assert.throws(() => helpers.parseProteinRange('not-a-number'));
});

test('protein reference ranges remain explicit in row totals and summary', () => {
  assert.match(script, /function parseProteinRange\(value\)/);
  assert.match(script, /proMin:protein\.min,proMax:protein\.max,proMid:protein\.mid/);
  assert.match(script, /formatProteinRange\(count\*value\.proMin,count\*value\.proMax,1\)/);
  assert.match(script, /formatProteinRange\(c\*v\.proMin,c\*v\.proMax,1\)/);
  assert.match(script, /value:formatProteinRange\(t\.proMin,t\.proMax,1\)/);
  assert.match(script, /function setLtrText\(element,value\)/);
  assert.match(script, /setLtrText\(totalEl,metric\.value\)/);
  assert.match(script, /data-val dir="ltr"/);
});

test('exchange plans use one catalog-based selection and a dedicated plan creator', () => {
  assert.match(script, /await loadExchangeCatalog\(\);/);
  assert.match(script, /create_exchange_nutrition_plan/);
  assert.doesNotMatch(script, /create_nutrition_plan/);
  assert.match(script, /function resetExchangeRows\(\)/);
  assert.match(script, /data-count-display/);
  assert.match(script, /if\(countDisplay\)countDisplay\.textContent=rnd\(r\.count,2\)/);
  assert.match(script, /resetExchangeRows\(\);/);
});

test('patient profile requests a fresh exchange module asset version', () => {
  assert.match(patientProfile, /js\/visit-exchange-plan\.js\?v=20261228-live-count-ltr-v1/);
});
