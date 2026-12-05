import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("meal item layout is compact on desktop and responsive on mobile", async () => {
 const builder=await readFile(join(process.cwd(),"js/diet-builder.js"),"utf8");
 const styles=await readFile(join(process.cwd(),"css/diet-builder.css"),"utf8");
 const pageStyles=await readFile(join(process.cwd(),"css/diet-plan.css"),"utf8");
 assert.match(builder,/renderTable\(rows,\{editable,caption,compact:true\}\)/);
 assert.match(builder,/class="dpb-empty-row"/);
 assert.ok(styles.includes("grid-template-columns:minmax(0,2fr) minmax(76px,.8fr) minmax(0,1.2fr) minmax(90px,1fr) 42px"));
 assert.ok(styles.includes("grid-template-columns:repeat(12,minmax(0,1fr));grid-template-rows:auto auto;gap:4px 6px"));
 assert.ok(styles.includes("td.dpb-food{grid-column:1;grid-row:1"));
 assert.ok(styles.includes("td.dpb-actions{grid-column:5;grid-row:1"));
 assert.ok(styles.includes("td.dpb-grams{grid-column:2;grid-row:1"));
 assert.ok(styles.includes("td.dpb-household{grid-column:3;grid-row:1"));
 assert.ok(styles.includes("td.dpb-notes{grid-column:4;grid-row:1"));
 assert.ok(styles.includes("td.dpb-empty{display:block;width:100%"));
 assert.doesNotMatch(pageStyles,/dpb-table--compact/);
});
