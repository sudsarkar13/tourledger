import assert from "node:assert/strict";
import { test } from "node:test";
import { matching, places } from "./places.ts";

// Latest first, as the data comes.
const journeys = [
  { from: "RK Ashram Marg", to: "Supreme Court", tour_id: "fair" },
  { from: "Hotel", to: "RK Ashram Marg", tour_id: "fair" },
  { from: "rk ashram marg ", to: "Supreme Court", tour_id: "fair" },
  { from: "Home", to: "Station", tour_id: "other" },
  { from: "Home", to: "Office", tour_id: "other" },
  { from: "", to: "", tour_id: "fair" },
];

test("each place once, whatever its capitals or spaces, in the latest spelling", () => {
  const all = places(journeys, "", "");
  assert.equal(all.filter((p) => p.toLowerCase() === "rk ashram marg").length, 1);
  assert.equal(all[0], "RK Ashram Marg");
  assert.ok(!all.includes(""));
});

test("places on this tour come before others", () => {
  const all = places(journeys, "fair", "");
  assert.ok(all.indexOf("Hotel") < all.indexOf("Home"));
});

test("what was travelled to or from the other end comes first, either way round", () => {
  assert.equal(places(journeys, "other", "Supreme Court")[0], "RK Ashram Marg");
  assert.deepEqual(places(journeys, "fair", "RK Ashram Marg").slice(0, 2), ["Supreme Court", "Hotel"]);
});

test("the other end itself is not offered", () => {
  assert.ok(!places(journeys, "fair", "Hotel").includes("Hotel"));
});

test("typing narrows the list, starts before middles", () => {
  const list = ["CTC Railway Station", "Station Road", "Supreme Court"];
  assert.deepEqual(matching(list, "sta"), ["Station Road", "CTC Railway Station"]);
  assert.deepEqual(matching(list, ""), list);
  assert.deepEqual(matching(list, "zzz"), []);
});

test("nothing is offered once a place is typed exactly, but its capitals can be fixed", () => {
  assert.deepEqual(matching(["Supreme Court"], "Supreme Court"), []);
  assert.deepEqual(matching(["Supreme Court"], "supreme court"), ["Supreme Court"]);
});
