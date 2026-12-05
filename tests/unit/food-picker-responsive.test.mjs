import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("shared food picker shows every food and uses one responsive selection panel", async () => {
 const source=await readFile("js/food-picker.js","utf8");
 assert.doesNotThrow(()=>new vm.Script(source,{filename:"js/food-picker.js"}));
 assert.match(source,/found\.map\(f=>/);
 assert.doesNotMatch(source,/found\.slice\(0,60\)/);
 assert.match(source,/grid-template-columns:minmax\(110px,\.7fr\) minmax\(160px,1fr\) minmax\(180px,1\.3fr\) auto/);
 assert.match(source,/dpfp-field--notes/);
 assert.match(source,/dpfp-field--action/);
 assert.doesNotMatch(source,/dpfp-nutrients|dpfp-nutrients span/);
});

test("diet food library loads all rows in stable bounded pages and invalidates old partial cache", async () => {
 const source=await readFile("js/diet.js","utf8");
 assert.match(source,/diet-library:v2:/);
 assert.match(source,/\.range\(from,from\+pageSize-1\)/);
 assert.match(source,/if\(page\.length<pageSize\)break/);
 assert.match(source,/\.order\('id',\{ascending:true\}\)/);
});
