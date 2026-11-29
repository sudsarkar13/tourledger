import assert from "node:assert/strict";
import { test } from "node:test";
import { dayAt, moveRow, planOf, rowsOf } from "./arrangePlan.ts";

const entries = [
  { id: "breakfast", date: "2026-11-14" },
  { id: "dinner", date: "2026-11-14" },
  { id: "lunch", date: "2026-11-14" },
  { id: "cab", date: "2026-11-15" },
];
const was = new Map(entries.map((e) => [e.id, e.date]));
const rows = rowsOf(entries);

test("each day has one heading, followed by its entries", () => {
  assert.deepEqual(rows, ["day:2026-11-14", "breakfast", "dinner", "lunch", "day:2026-11-15", "cab"]);
  assert.deepEqual(planOf(rows, was).moves, []);
});

test("moving within a day changes the order and no date", () => {
  const { ids, moves } = planOf(moveRow(rows, 3, 2), was);
  assert.deepEqual(ids, ["breakfast", "lunch", "dinner", "cab"]);
  assert.deepEqual(moves, []);
});

test("moving under another day's heading changes that entry's date only", () => {
  const next = moveRow(rows, 3, 5);
  assert.deepEqual(planOf(next, was).moves, [{ id: "lunch", date: "2026-11-15" }]);
  assert.equal(dayAt(next, next.indexOf("lunch")), "2026-11-15");
  // Back again, and nothing is left to change.
  assert.deepEqual(planOf(moveRow(next, 5, 3), was).moves, []);
});

test("nothing goes above the first heading", () => {
  const next = moveRow(rows, 5, 0);
  assert.deepEqual(next.slice(0, 2), ["day:2026-11-14", "cab"]);
  assert.deepEqual(planOf(next, was).moves, [{ id: "cab", date: "2026-11-14" }]);
});

test("a day emptied keeps its heading, to drag back to", () => {
  const next = moveRow(rows, 5, 1);
  assert.deepEqual(next.at(-1), "day:2026-11-15");
});

test("a row that is gone moves nothing", () => {
  assert.deepEqual(moveRow(rows, -1, 1), rows);
  assert.deepEqual(moveRow(rows, 1, -1), rows);
});
