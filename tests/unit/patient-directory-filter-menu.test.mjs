import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, css] = await Promise.all([
  readFile(new URL('../../patient.html', import.meta.url), 'utf8'),
  readFile(new URL('../../css/patient.css', import.meta.url), 'utf8')
]);

test('patient classification menu always contains all five filters', () => {
  const filters = [...html.matchAll(/data-status-filter="(all|active|expired|unknown|linked)"/g)].map(match => match[1]);
  assert.deepEqual(filters, ['all', 'active', 'expired', 'unknown', 'linked']);
});

test('patient classification menu is not clipped by its directory shell', () => {
  const shell = css.match(/\\.patient-directory-shell\\s*\\{([^}]*)\\}/)?.[1] || '';
  const header = css.match(/\\.patient-directory-header\\s*\\{([^}]*)\\}/)?.[1] || '';
  const views = css.match(/\\.patient-record-views\\s*\\{([^}]*)\\}/)?.[1] || '';
  assert.match(shell, /overflow:\\s*visible/);
  assert.doesNotMatch(shell, /overflow:\\s*hidden/);
  assert.match(header, /position:\\s*relative/);
  assert.match(header, /z-index:\\s*2/);
  assert.match(views, /z-index:\\s*3/);
});
