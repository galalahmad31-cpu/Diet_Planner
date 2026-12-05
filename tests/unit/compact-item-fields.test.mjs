import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("compact day editor keeps item and delete together, with all fields on one row", async () => {
  const builder = await readFile(join(process.cwd(), "js/diet-builder.js"), "utf8");
  const styles = await readFile(join(process.cwd(), "css/diet-plan.css"), "utf8");
  assert.match(builder, /class="dpb-food"/);
  assert.match(builder, /class="dpb-grams"/);
  assert.match(builder, /class="dpb-household"/);
  assert.match(builder, /class="dpb-notes"/);
  assert.match(builder, /class="dpb-actions no-print"/);
  assert.match(styles, /\.dpb-table--compact tr\{display:grid;grid-template-columns:repeat\(12,minmax\(0,1fr\)\);grid-template-rows:auto auto/);
  assert.match(styles, /td\.dpb-food\{grid-column:1\/12;grid-row:1/);
  assert.match(styles, /td\.dpb-actions\{grid-column:12\/13;grid-row:1/);
  assert.match(styles, /td\.dpb-grams\{grid-column:1\/5;grid-row:2/);
  assert.match(styles, /td\.dpb-household\{grid-column:5\/8;grid-row:2/);
  assert.match(styles, /td\.dpb-notes\{grid-column:8\/13;grid-row:2/);
  assert.match(styles, /td\.dpb-notes input\{width:100%;min-width:0/);
  assert.doesNotMatch(styles, /dpb-table--compact td:nth-child\(2\)::before\{content:"الكمية"\}/);
  assert.doesNotMatch(styles, /dpb-table--compact td:nth-child\(3\)::before\{content:"المقياس"\}/);
  assert.doesNotMatch(styles, /dpb-table--compact td:nth-child\(4\)::before\{content:"ملاحظة"\}/);
});
