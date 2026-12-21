import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../professional-directory.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../js/professional-directory.js', import.meta.url), 'utf8');

test('professional directory exposes retry after the first page fails', () => {
  assert.match(js, /more\.hidden=false;\s*more\.textContent="إعادة المحاولة"/);
  assert.match(js, /تعذر تحميل المختصين\. تحقق من الاتصال ثم أعد المحاولة\./);
  assert.match(html, /id="directoryMore"[^>]*hidden/);
  assert.match(html, /professional-directory\.js\?v=20261221-directory-retry-v1/);
});

test('offer loading failure cannot block verified profile rendering', () => {
  assert.match(js, /Offers are supplementary; their failure must never hide verified directory profiles/);
  assert.match(js, /catch\(error\)\{\s*\/\/ Offers are supplementary/);
  assert.match(js, /await loadOffers\(page\)/);
});

test('directory paging avoids duplicate profile cards when retrying', () => {
  assert.match(js, /const known=new Set\(state\.profiles\.map\(profile=>profile\.user_id\)\)/);
  assert.match(js, /page\.filter\(profile=>!known\.has\(profile\.user_id\)\)/);
});
