import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("compact food rows apply only to phone widths", async () => {
 const builder=await readFile(join(process.cwd(),"js/diet-builder.js"),"utf8");
 const styles=await readFile(join(process.cwd(),"css/diet-builder.css"),"utf8");
 const pageStyles=await readFile(join(process.cwd(),"css/diet-plan.css"),"utf8");
 assert.match(builder,/renderTable\(rows,\{editable,caption,compact:true\}\)/);
 assert.match(builder,/class="dpb-empty-row"/);
 const phoneBlock=styles.match(/@media\(max-width:640px\)\{([\s\S]*?)\n\}/)?.[1]||"";
 assert.ok(phoneBlock.includes(".dpb-table--compact tr{display:grid;grid-template-columns:repeat(12,minmax(0,1fr))"));
 assert.ok(phoneBlock.includes("td.dpb-food{grid-column:1/11;grid-row:1"));
 assert.ok(phoneBlock.includes("td.dpb-actions{grid-column:11/13;grid-row:1"));
 assert.ok(phoneBlock.includes("td.dpb-grams{grid-column:1/5;grid-row:2"));
 assert.ok(phoneBlock.includes("td.dpb-household{grid-column:5/9;grid-row:2"));
 assert.ok(phoneBlock.includes("td.dpb-notes{grid-column:9/13;grid-row:2"));
 assert.doesNotMatch(styles.slice(0,styles.indexOf("/* Phone-only compact food rows")),/dpb-table--compact/);
 assert.doesNotMatch(pageStyles,/dpb-table--compact/);
});
