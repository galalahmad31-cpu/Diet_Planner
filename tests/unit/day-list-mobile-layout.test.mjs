import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../../css/diet-plan.css', import.meta.url), 'utf8');
const source = css.slice(css.lastIndexOf('/* Phone day index:'));

test('phone day list uses a compact responsive row without changing larger screens', () => {
  assert.match(source, /@media\(max-width:640px\)/);
  assert.match(source, /\.day-list-row\{[\s\S]*?grid-template-columns:minmax\(0,1fr\) auto/);
  assert.match(source, /\.day-list-open\{[\s\S]*?grid-template-columns:30px minmax\(0,1fr\) auto 10px/);
  assert.match(source, /\.day-list-status\{[\s\S]*?text-overflow:ellipsis/);
  assert.match(source, /\.day-list-actions button\{[\s\S]*?width:29px;height:29px/);
  assert.match(source, /@media\(max-width:380px\)/);
  assert.doesNotMatch(source, /@media\(min-width/);
});
