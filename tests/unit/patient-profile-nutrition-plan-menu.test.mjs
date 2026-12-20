import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../../js/patient-profile.js', import.meta.url), 'utf8');

test('nutrition plan menu remains open and usable after deleting a grams plan', () => {
  assert.match(source, /async function loadNutritionPlans\(\{ autoOpenLatest = false, keepMenuOpen = false \} = \{\}\)/);
  assert.match(source, /menu\.open = menuWasOpen \|\| keepMenuOpen/);
  assert.match(source, /await loadNutritionPlans\(\{ keepMenuOpen: true \}\)/);
});

test('nutrition plan menu remains open after deleting an exchange plan', () => {
  assert.match(source, /dp-exchange-plan-deleted[\s\S]*?loadNutritionPlans\(\{ keepMenuOpen: true \}\)/);
});

test('plan menu restoration does not replace the existing list or duplicate listeners', () => {
  assert.equal((source.match(/addEventListener\('dp-exchange-plan-deleted'/g) || []).length, 1);
  assert.equal((source.match(/addEventListener\('dp-nutrition-plan-content-changed'/g) || []).length, 1);
  assert.match(source, /list\.replaceChildren\(\)/);
});
