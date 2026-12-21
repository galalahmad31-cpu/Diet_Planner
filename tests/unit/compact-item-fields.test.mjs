import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("meal item renderer keeps food, quantity, household measure, note and delete in a stable order", async () => {
 const builder=await readFile(join(process.cwd(),"js/diet-builder.js"),"utf8");
 const renderStart=builder.indexOf("function renderTable(");
 const renderEnd=builder.indexOf("\nfunction bind(",renderStart);
 assert.ok(renderStart>=0&&renderEnd>renderStart,"shared table renderer must exist");
 const renderer=builder.slice(renderStart,renderEnd);
 const fields=["dpb-food","dpb-grams","dpb-household","dpb-notes","dpb-actions"];
 const positions=fields.map(field=>renderer.indexOf('class="'+field));
 assert.ok(positions.every(position=>position>=0),"all five item fields must be rendered");
 assert.deepEqual([...positions],[...positions].sort((a,b)=>a-b),"item fields must keep a stable visual and DOM order");
 assert.match(renderer,/aria-label="الكمية بالجرام"/);
 assert.match(renderer,/aria-label="ملاحظة الصنف"/);
 assert.match(renderer,/aria-label="حذف \x27\+esc\(row\.name\|\|\x27الصنف\x27\)/);
});
