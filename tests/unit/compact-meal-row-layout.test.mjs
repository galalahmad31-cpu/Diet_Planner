import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("meal item rows stay compact on wide screens and remain readable on phones", async () => {
 const builder=await readFile(join(process.cwd(),"js/diet-builder.js"),"utf8");
 const styles=await readFile(join(process.cwd(),"css/diet-builder.css"),"utf8");
 const pageStyles=await readFile(join(process.cwd(),"css/diet-plan.css"),"utf8");
 assert.match(builder,/renderTable\(rows,\{editable,caption,compact:true\}\)/);
 assert.match(builder,/class="dpb-empty-row"/);
 assert.match(styles,/\.dpb-table--compact tr\{display:grid;grid-template-columns:minmax\(0,2fr\) minmax\(82px,\.8fr\) minmax\(0,1\.35fr\) minmax\(110px,1\.2fr\) 46px;grid-template-rows:auto/);
 assert.match(styles,/@media\(max-width:760px\)\{[\s\S]*?\\s*\.dpb-table--compact tr\{grid-template-columns:repeat\(12,minmax\(0,1fr\)\);grid-template-rows:auto auto/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-food\{grid-column:1;grid-row:1/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-actions\{grid-column:5;grid-row:1/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-grams\{grid-column:2;grid-row:1/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-household\{grid-column:3;grid-row:1/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-notes\{grid-column:4;grid-row:1/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-empty\{display:block;width:100%/);
 assert.doesNotMatch(pageStyles,/dpb-table--compact/);
});
