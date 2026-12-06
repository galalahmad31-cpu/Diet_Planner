import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, css, js] = await Promise.all([
  readFile(new URL('../../diet.html', import.meta.url), 'utf8'),
  readFile(new URL('../../css/diet.css', import.meta.url), 'utf8'),
  readFile(new URL('../../js/diet.js', import.meta.url), 'utf8')
]);

test('diet template form keeps the requested paired field order', () => {
  const fields = html.slice(html.indexOf('class="diet-template-fields"'), html.indexOf('class="diet-template-form-actions"'));
  const ids = [...fields.matchAll(/id="(dietName|description|visibility|notes)"/g)].map(match => match[1]);
  assert.deepEqual(ids, ['dietName', 'description', 'visibility', 'notes']);
  assert.match(css, /\.diet-template-fields\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /@media\(max-width:340px\).*diet-template-fields\{grid-template-columns:minmax\(0,1fr\)\}/s);
});

test('cancel and save actions are available at the form footer and share existing handlers', () => {
  assert.match(html, /id="cancelEditorBottom"/);
  assert.match(html, /id="saveDietBottom"/);
  assert.match(js, /\$\('cancelEditorBottom'\)\.onclick=closeEditor/);
  assert.match(js, /\$\('saveDietBottom'\)\.onclick=save/);
  assert.match(js, /if\(!user\|\|saveInProgress\)return/);
  assert.match(js, /buttons\.forEach\(button=>\{button\.disabled=true/);
});
