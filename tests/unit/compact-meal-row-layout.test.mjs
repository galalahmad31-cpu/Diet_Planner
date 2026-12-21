import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [builder, styles, pageStyles, profileHtml, dietHtml, profileJs] = await Promise.all([
 readFile(new URL("../../js/diet-builder.js", import.meta.url), "utf8"),
 readFile(new URL("../../css/diet-builder.css", import.meta.url), "utf8"),
 readFile(new URL("../../css/diet-plan.css", import.meta.url), "utf8"),
 readFile(new URL("../../patient-profile.html", import.meta.url), "utf8"),
 readFile(new URL("../../diet.html", import.meta.url), "utf8"),
 readFile(new URL("../../js/patient-profile.js", import.meta.url), "utf8")
]);

test("one semantic renderer owns food rows, fields, notes and delete actions", () => {
 assert.match(builder, /function renderTable\(rows/);
 assert.match(builder, /data-dpb-field="grams"/);
 assert.match(builder, /data-dpb-field="notes"/);
 assert.match(builder, /data-dpb-notes-toggle/);
 assert.match(builder, /data-dpb-delete/);
 assert.match(builder, /handlers\.onDelete\?\./);
 assert.match(builder, /handlers\.onInput\?\./);
 assert.match(builder, /handlers\.onChange\?\./);
 assert.match(builder, /function renderMealCard[\s\S]*?compact:true/);
});

test("mobile food item stays on one compact horizontal row", () => {
 const mobile = styles.match(/@media\(max-width:640px\)\{([\s\S]*?)\n\}/)?.[1] || "";
 assert.ok(mobile.includes("grid-template-columns:minmax(0,1fr) 88px 34px"));
 assert.match(mobile, /\.dpb-table--compact td\.dpb-food\{grid-area:food;justify-content:flex-start/);
 assert.match(mobile, /td\.dpb-grams input/);
 assert.match(mobile, /td\.dpb-household/);
 assert.match(mobile, /dpb-notes-toggle/);
 assert.match(mobile, /dpb-inline-delete/);
 assert.doesNotMatch(mobile, /grid-template-rows:auto auto auto/);
 assert.doesNotMatch(mobile, /td\.dpb-notes\{grid-column:1\/-1/);
});

test("mobile notes are revealed on demand without reserving a permanent row", () => {
 assert.match(builder, /row\.classList\.toggle\('dpb-notes-open',!expanded\)/);
 assert.match(builder, /input\.focus\(\)/);
 assert.match(styles, /tr\.dpb-notes-open td\.dpb-notes input\{\s*display:block/);
 assert.match(styles, /\.dpb-notes-toggle\[aria-expanded="true"\]/);
});

test("tablet uses a compact table without forced stacked cards", () => {
 assert.match(styles, /@media\(min-width:641px\)/);
 assert.match(styles, /\.dpb-table--compact\{min-width:620px\}/);
 assert.match(styles, /\.dpb-table--compact \.dpb-household\{min-width:140px\}/);
 const tabletBlock = styles.split("@media(min-width:641px)")[1]?.split("@media(min-width:1101px)")[0] || "";
 assert.doesNotMatch(tabletBlock, /tr\.dpb-row\{display:grid/);
});

test("desktop uses available width and retains clear action and note columns", () => {
 assert.match(styles, /@media\(min-width:1101px\)/);
 assert.match(styles, /\.dpb-table-wrap--compact\{overflow-x:visible\}/);
 assert.match(styles, /\.dpb-table--compact\{min-width:0\}/);
 assert.match(builder, /<th>الصنف<\/th><th>الكمية<\/th><th>المقياس المنزلي<\/th><th>ملاحظة<\/th>/);
 assert.match(builder, /<td class="dpb-actions no-print">/);
});

test("responsive meal-row rules remain centralized and assets are cache-busted", () => {
 assert.doesNotMatch(pageStyles, /dpb-table--compact/);
 assert.equal((styles.match(/Responsive meal-item grid:/g)||[]).length,1);
 assert.ok(profileHtml.includes("diet-builder.css?v=20261221-mobile-meal-notes-fix-v1"));
 assert.ok(dietHtml.includes("diet-builder.css?v=20261221-clinical-meal-rows-v1"));
 assert.ok(dietHtml.includes("diet-builder.js?v=20261221-clinical-meal-rows-v1"));
 assert.ok(profileJs.includes("diet-builder.js?v=20261221-clinical-meal-rows-v1"));
});
