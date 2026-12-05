import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("compact day editor uses unlabeled item fields", async () => {
  const builder = await readFile(join(process.cwd(), "js/diet-builder.js"), "utf8");
  const styles = await readFile(join(process.cwd(), "css/diet-plan.css"), "utf8");
  assert.match(builder, /placeholder="'\+\(compact\?'':'ملاحظة الصنف'\)\+'"/);
  assert.match(styles, /\.dpb-table--compact thead\{display:none\}/);
  assert.doesNotMatch(styles, /dpb-table--compact td:nth-child\(2\)::before\{content:"الكمية"\}/);
  assert.doesNotMatch(styles, /dpb-table--compact td:nth-child\(3\)::before\{content:"المقياس"\}/);
  assert.doesNotMatch(styles, /dpb-table--compact td:nth-child\(4\)::before\{content:"ملاحظة"\}/);
  assert.match(styles, /dpb-table--compact td\.dpb-notes input\{width:100%\}/);
});
