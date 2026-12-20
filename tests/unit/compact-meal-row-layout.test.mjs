import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("compact food rows keep every field on one horizontal row at phone widths", async () => {
 const builder=await readFile(join(process.cwd(),"js/diet-builder.js"),"utf8");
 const styles=await readFile(join(process.cwd(),"css/diet-builder.css"),"utf8");
 const pageStyles=await readFile(join(process.cwd(),"css/diet-plan.css"),"utf8");
 assert.match(builder,/renderTable\(rows,\{editable,caption,compact:true\}\)/);
 assert.match(builder,/class="dpb-empty-row"/);
 const phoneBlock=styles.match(/@media\(max-width:640px\)\{([\s\S]*?)\n\}/)?.[1]||"";
 assert.ok(phoneBlock.includes(".dpb-table--compact tr{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)"));
 assert.match(phoneBlock,/\.dpb-table--compact td\{[^}]*grid-row/);
 for (const field of ["food","grams","household","notes","actions"]) {
  assert.match(phoneBlock,new RegExp("td\\.dpb-"+field+"\\{[^}]*grid-column:"),field+" must have an explicit responsive position");
 }
 assert.match(phoneBlock,/td\.dpb-household::before\{content:"المقياس المنزلي"/);
 assert.match(phoneBlock,/td\.dpb-household\{grid-column:2;grid-row:2;/);
 assert.match(phoneBlock,/td\.dpb-food\{grid-column:1\/-1;grid-row:1;/);
 assert.match(phoneBlock,/td\.dpb-notes\{grid-column:1\/-1;grid-row:3;/);
 assert.doesNotMatch(styles.slice(0,styles.indexOf("/* Responsive food rows:")),/dpb-table--compact/);
 assert.doesNotMatch(pageStyles,/dpb-table--compact/);
});
