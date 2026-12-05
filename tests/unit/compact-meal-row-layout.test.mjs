import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("meal editor always uses the shared compact item layout", async () => {
 const builder=await readFile(join(process.cwd(),"js/diet-builder.js"),"utf8");
 const styles=await readFile(join(process.cwd(),"css/diet-builder.css"),"utf8");
 const pageStyles=await readFile(join(process.cwd(),"css/diet-plan.css"),"utf8");
 assert.match(builder,/renderTable\(rows,\{editable,caption,compact:true\}\)/);
 assert.match(builder,/class="dpb-empty-row"/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-actions button\{[^}]*min-width:42px;min-height:38px/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-food\{grid-column:1\/11/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-actions\{grid-column:11\/13/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-grams\{grid-column:1\/5/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-household\{grid-column:5\/9/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-notes\{grid-column:9\/13/);
 assert.match(styles,/\.dpb-table--compact td\.dpb-empty\{display:block;width:100%/);
 assert.doesNotMatch(pageStyles,/dpb-table--compact/);
});
