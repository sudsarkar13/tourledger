import assert from "node:assert/strict";
import { test } from "node:test";
import { dayAt, moveRow, planOf, rowsOf } from "./arrangePlan.ts";

// Latest on top, as shown: Dinner was typed before Lunch.
const entries = [
  { id: "cab", date: "2026-11-15" },
  { id: "lunch", date: "2026-11-14" },
  { id: "dinner", date: "2026-11-14" },
  { id: "breakfast", date: "2026-11-14" },
];
const was = new Map(entries.map((e) => [e.id, e.date]));
const rows = rowsOf(entries);

test("each day has one heading, followed by its entries", () => {
  assert.deepEqual(rows, ["day:2026-11-15", "cab", "day:2026-11-14", "lunch", "dinner", "breakfast"]);
  assert.deepEqual(planOf(rows, was).moves, []);
});

test("saved oldest first, the reverse of what is shown", () => {
  // Dinner dragged above Lunch, where the later meal belongs.
  const { ids, moves } = planOf(moveRow(rows, 4, 3), was);
  assert.deepEqual(ids, ["breakfast", "lunch", "dinner", "cab"]);
  assert.deepEqual(moves, []);
});

test("moving under another day's heading changes that entry's date only", () => {
  const next = moveRow(rows, 3, 1);
  assert.deepEqual(planOf(next, was).moves, [{ id: "lunch", date: "2026-11-15" }]);
  assert.equal(dayAt(next, next.indexOf("lunch")), "2026-11-15");
  // Back again, and nothing is left to change.
  assert.deepEqual(planOf(moveRow(next, 1, 3), was).moves, []);
});

test("nothing goes above the first heading", () => {
  const next = moveRow(rows, 5, 0);
  assert.deepEqual(next.slice(0, 2), ["day:2026-11-15", "breakfast"]);
  assert.deepEqual(planOf(next, was).moves, [{ id: "breakfast", date: "2026-11-15" }]);
});

test("a day emptied keeps its heading, to drag back to", () => {
  const next = moveRow(rows, 1, 5);
  assert.deepEqual(next.slice(0, 2), ["day:2026-11-15", "day:2026-11-14"]);
});

test("a row that is gone moves nothing", () => {
  assert.deepEqual(moveRow(rows, -1, 1), rows);
  assert.deepEqual(moveRow(rows, 1, -1), rows);
});
