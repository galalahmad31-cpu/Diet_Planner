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

test('template preview is a separate read-only action from editing', () => {
  assert.match(js, /data-preview="\$\{d\.id\}"/);
  assert.match(js, /data-edit="\$\{d\.id\}"/);
  assert.match(js, /openDiet\(preview\.dataset\.preview,'preview'\)/);
  assert.match(js, /openDiet\(edit\.dataset\.edit,'edit'\)/);
  assert.match(js, /closeButton\.innerHTML=ro\?/);
  assert.match(js, /إغلاق المعاينة/);
  assert.match(js, /diet-preview-source-hidden/);
  assert.match(js, /Array\.from\(content\.children\)/);
  assert.doesNotMatch(js, /data-open="\$\{d\.id\}"/);
});

test('preview styling hides editor metadata and keeps a compact close control', () => {
  assert.match(css, /#editor\.is-viewing \.diet-preview-source-hidden\{display:none!important\}/);
  assert.match(css, /button:not\(#cancelEditor\):not\(#printDietPreview\)\{display:none!important\}/);
  assert.match(css, /#editor\.is-viewing #cancelEditor\{display:inline-grid/);
  assert.match(css, /\.diet-preview-host\{display:block!important;width:100%/);
});


test('read-only preview starts at the top and always renders template identity', () => {
  assert.match(js, /editor\.scrollTop=0/);
  assert.match(js, /shell\.scrollTop=0/);
  assert.match(js, /const dietName=d\.name\|\|\$\('dietName'\)\.value\|\|'دايت غذائي'/);
  assert.match(js, /const description=d\.description\|\|\$\('description'\)\.value\|\|''/);
  assert.match(js, /<h1>\'\+esc\(dietName\)\+'<\/h1>/);
  assert.ok(js.includes('esc(visibilityLabel)'));
});


test('read-only preview stays above the fixed app header, centered, and exposes its close action', () => {
  assert.match(css, /#editor\\.is-viewing\\{[\\s\\S]*?z-index:10050!important/);
  assert.match(css, /#editor\\.is-viewing\\{[\\s\\S]*?align-items:center!important/);
  assert.match(css, /#editor\\.is-viewing>\\.diet-editor-shell\\{[\\s\\S]*?max-height:calc\\(100dvh/);
  assert.match(css, /#editor\\.is-viewing #cancelEditor\\{[\\s\\S]*?visibility:visible!important/);
  assert.match(css, /#editor\\.is-viewing>\\.diet-editor-shell>\\.p-3,[\\s\\S]*?overflow-y:auto!important/);
});
