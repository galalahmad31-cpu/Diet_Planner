import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const script = await readFile(new URL('../../js/visit-exchange-plan.js', import.meta.url), 'utf8');

test('exchange plan uses the database exchange catalog as its nutrition source', () => {
  assert.match(script, /from\('food_exchanges'\)/);
  assert.match(script, /select\('id,sort_order,group_name,subgroup_name,kcal,carb,protein,fat'\)/);
  assert.doesNotMatch(script, /kcal:60|kcal:25|kcal:115|kcal:80|kcal:45/);
  assert.match(script, /function selectedExchange\(group\)/);
});

test('protein reference ranges remain explicit in row totals and summary', () => {
  assert.match(script, /function parseProteinRange\(value\)/);
  assert.match(script, /proMin:protein\.min,proMax:protein\.max,proMid:protein\.mid/);
  assert.match(script, /formatProteinRange\(count\*value\.proMin,count\*value\.proMax,1\)/);
  assert.match(script, /value:formatProteinRange\(t\.proMin,t\.proMax,1\)/);
});

test('exchange plans use one catalog-based selection and a dedicated plan creator', () => {
  assert.match(script, /await loadExchangeCatalog\(\);/);
  assert.match(script, /create_exchange_nutrition_plan/);
  assert.doesNotMatch(script, /create_nutrition_plan/);
  assert.match(script, /function resetExchangeRows\(\)/);
  assert.match(script, /resetExchangeRows\(\);/);
});
