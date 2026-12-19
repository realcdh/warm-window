import test from "node:test";
import assert from "node:assert/strict";
import { learn, chance, coldLine, interval, coldest, suggest } from "../js/engine.js";

const flat = (c) => new Array(14 * 24).fill(c);

test("coldest counts both ends and refuses gaps", () => {
  assert.equal(coldest([3, -2, 5, 1], 0, 1), -2);
  assert.equal(coldest([3, null, 5], 0, 2), null);
});
test("chance falls as it gets warmer and as days pass", () => {
  const m = learn([]);
  assert.ok(chance(m, -10, 2) > chance(m, 0, 2));
  assert.ok(chance(m, -3, 1) > chance(m, -3, 12));
});
test("the cold line is where the chance meets the target", () => {
  const m = learn([{ feels: -8, day: 2, reacted: true }]);
  assert.ok(Math.abs(chance(m, coldLine(m, 3, 1.8), 3, 1.8) - 0.2) < 1e-6);
});
test("good trips lower the line, symptoms raise it", () => {
  const base = coldLine(learn([]), 5);
  assert.ok(coldLine(learn([{ feels: -6, day: 5, reacted: false }]), 5) < base);
  assert.ok(coldLine(learn([{ feels: 2, day: 5, reacted: true }]), 5) > base);
});
test("the interval narrows with evidence", () => {
  const logs = [];
  for (let i = 0; i < 20; i++) logs.push({ feels: -15 + i, day: 4, reacted: -15 + i < -5 });
  const a = interval(learn([]), 4), b = interval(learn(logs), 4);
  assert.ok(b.high - b.low < (a.high - a.low) / 2);
  assert.ok(b.low <= -5 && b.high >= -6);
});
test("keeps a plan that already clears the line", () => {
  const s = suggest({ index: 2 * 24 + 8, hours: 1, flexDays: 1 }, flat(20), learn([]), {});
  assert.equal(s.why, "clears");
  assert.equal(s.move, 0);
});
test("takes the smallest move that clears, not the warmest", () => {
  const x = flat(-12);
  for (let h = 11; h <= 13; h++) x[48 + h] = 3; // clears, 3 h later
  for (let h = 12; h <= 14; h++) x[72 + h] = 9; // warmer, a day later
  const s = suggest({ index: 48 + 8, hours: 1, flexDays: 1 }, x, learn([]), { lines: Object.fromEntries([...Array(14).keys()].map((d) => [d, 0])) });
  assert.equal(s.why, "moved");
  assert.equal(s.index, 48 + 11);
});
test("does not shuffle the day for less than a degree", () => {
  const x = flat(-12);
  x[48 + 13] = x[48 + 14] = -11.5;
  assert.equal(suggest({ index: 48 + 8, hours: 1, flexDays: 0 }, x, learn([]), {}).why, "no-better");
});
test("never suggests the past, a closed hour, a day before infusion, or a fixed errand", () => {
  const x = flat(-12);
  for (let i = 0; i < 24; i++) x[i] = 10;
  for (const [flexDays, now] of [[1, 24], [-1, 0]]) {
    const s = suggest({ index: 24 + 9, hours: 1, flexDays }, x, learn([]), { now });
    assert.equal(s.index, 24 + 9);
  }
  const s = suggest({ index: 24 + 9, hours: 2, flexDays: 2 }, x, learn([]), { open: 8, close: 18 });
  assert.ok(s.index >= 8 && s.index + 2 <= 18);
});
