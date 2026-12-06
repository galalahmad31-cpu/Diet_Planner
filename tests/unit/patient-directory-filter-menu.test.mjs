import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, css] = await Promise.all([
  readFile(new URL('../../patient.html', import.meta.url), 'utf8'),
  readFile(new URL('../../css/patient.css', import.meta.url), 'utf8')
]);

function cssRule(selector) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, 'Expected CSS selector: ' + selector);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

test('patient classification menu always contains all five filters', () => {
  const filters = [...html.matchAll(/data-status-filter="(all|active|expired|unknown|linked)"/g)].map(match => match[1]);
  assert.deepEqual(filters, ['all', 'active', 'expired', 'unknown', 'linked']);
});

test('patient classification menu is not clipped by its directory shell', () => {
  const shell = cssRule('.patient-directory-shell');
  const header = cssRule('.patient-directory-header');
  const views = cssRule('.patient-record-views');
  assert.ok(shell.includes('overflow:visible;'));
  assert.ok(!shell.includes('overflow:hidden;'));
  assert.ok(header.includes('position:relative;'));
  assert.ok(header.includes('z-index:2;'));
  assert.ok(views.includes('z-index:3;'));
});
