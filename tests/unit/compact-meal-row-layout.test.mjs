import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("compact meal items use a single responsive layout and preserve all controls", async () => {
 const builder=await readFile(join(process.cwd(),"js/diet-builder.js"),"utf8");
 const styles=await readFile(join(process.cwd(),"css/diet-builder.css"),"utf8");
 const pageStyles=await readFile(join(process.cwd(),"css/diet-plan.css"),"utf8");
 assert.match(builder,/renderTable\(rows,\{editable,caption,compact:true\}\)/);
 assert.match(builder,/class="dpb-inline-delete" data-dpb-delete/);
 assert.match(builder,/placeholder="\x27\+\(compact\?\x27إضافة ملاحظة\x27/);
 assert.match(builder,/editable&&!compact\?'<td class="dpb-actions no-print"/);
 assert.match(builder,/compact\?\[36,16,30,18\]/);
 const phoneBlock=styles.match(/@media\(max-width:640px\)\{([\s\S]*?)\n\}/)?.[1]||"";
 assert.ok(phoneBlock.includes(".dpb-table--compact tr.dpb-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)"));
 assert.match(phoneBlock,/td\.dpb-food\{grid-column:1\/-1;grid-row:1/);
 assert.match(phoneBlock,/td\.dpb-grams\{grid-column:1;grid-row:2/);
 assert.match(phoneBlock,/td\.dpb-household\{grid-column:2;grid-row:2/);
 assert.match(phoneBlock,/td\.dpb-household::before\{content:"المقياس المنزلي"/);
 assert.match(phoneBlock,/td\.dpb-notes\{grid-column:1\/-1;grid-row:3/);
 assert.match(phoneBlock,/dpb-notes input:placeholder-shown:not\(:focus\)/);
 assert.match(phoneBlock,/dpb-inline-delete/);
 assert.doesNotMatch(styles.slice(0,styles.indexOf("/* Compact meal item layout:")),/dpb-table--compact/);
 assert.doesNotMatch(pageStyles,/dpb-table--compact/);
});
