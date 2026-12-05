import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { join } from "node:path";

test("shared diet builder parses as valid JavaScript", async () => {
  const source = await readFile(join(process.cwd(), "js/diet-builder.js"), "utf8");
  assert.doesNotThrow(() => new vm.Script(source, { filename: "js/diet-builder.js" }));
});
