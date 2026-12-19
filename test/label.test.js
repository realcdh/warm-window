import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TIPS, REPORT, EMERGENCY } from "../js/label.js";

test("every quoted sentence is in the FDA patient information", () => {
  const source = readFileSync(new URL("./label_source.txt", import.meta.url), "utf8");
  for (const q of [...TIPS, REPORT, ...EMERGENCY]) assert.ok(source.includes(q), q);
});
