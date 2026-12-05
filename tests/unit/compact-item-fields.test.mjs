import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("compact day editor keeps item and delete together, with all fields on one row", async () => {
  const builder = await readFile(join(process.cwd(), "js/diet-builder.js"), "utf8");
  const styles = await readFile(join(process.cwd(), "css/diet-builder.css"), "utf8");
  const pageStyles = await readFile(join(process.cwd(), "css/diet-plan.css"), "utf8");
  assert.match(builder, /class="dpb-food"/);
  assert.match(builder, /class="dpb-grams"/);
  assert.match(builder, /class="dpb-household"/);
  assert.match(builder, /class="dpb-notes"/);
  assert.match(builder, /class="dpb-actions no-print"/);
  assert.match(builder, /renderTable\(rows,\{editable,caption,compact:true\}\)/);
  assert.match(styles, /\.dpb-table--compact tr\{display:grid;grid-template-columns:repeat\(12,minmax\(0,1fr\)\);grid-template-rows:auto auto/);
  assert.match(styles, /td\.dpb-food\{grid-column:1\/11/);
  assert.match(styles, /td\.dpb-actions\{grid-column:11\/13/);
  assert.match(styles, /td\.dpb-grams\{grid-column:1\/5/);
  assert.match(styles, /td\.dpb-household\{grid-column:5\/9/);
  assert.match(styles, /td\.dpb-notes\{grid-column:9\/13/);
  assert.match(styles, /td\.dpb-notes input\{width:100%;min-width:0/);
  assert.match(styles, /td\.dpb-actions button\{[^}]*min-width:42px;min-height:38px/);
  assert.match(styles, /td\.dpb-empty\{display:block;width:100%/);
  assert.doesNotMatch(pageStyles, /dpb-table--compact/);
});

test("day editor stacks every meal at full width on desktop and smaller screens", async () => {
  const styles = await readFile(join(process.cwd(), "css/diet-plan.css"), "utf8");
  assert.match(styles, /\.day-meals-list\{display:grid;grid-template-columns:minmax\(0,1fr\)!important;grid-auto-flow:row!important/);
  assert.match(styles, /\.day-meal-accordion\{grid-column:1\/-1;width:100%;min-width:0/);
});
});
