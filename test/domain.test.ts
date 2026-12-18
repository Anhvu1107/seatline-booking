import { test } from "node:test";
import assert from "node:assert/strict";
import * as d from "../src/domain";

test("a mixed request fails as a unit", () => {
  assert.throws(() =>
    d.apply(d.initial, { type: "reserve", seats: ["A1", "A4"] }, 1),
  );
  assert.equal(d.taken(d.initial).has("A1"), false);
});
test("cancel releases booked seats and reverses ticket revenue", () => {
  const s = d.apply(d.initial, { type: "reserve", seats: ["A1", "E2"] }, 1);
  assert.equal(d.report(s).revenueUSD, 30);
  assert.deepEqual(d.apply(s, { type: "cancel", id: "SL-0001" }, 2), d.initial);
});
test("suggestions respect aisles for every group size", () => {
  for (let n = 1; n <= 6; n++) {
    const result = d.best(d.initial, n);
    assert.equal(result.length, n);
    const zone = (id: string) =>
      [3, 9, 12].find((end) => Number(id.slice(1)) <= end);
    assert.equal(new Set(result.map(zone)).size, 1);
    assert.equal(new Set(result.map((s) => s[0])).size, 1);
  }
});
test("duplicate seats are rejected", () =>
  assert.throws(() =>
    d.apply(d.initial, { type: "reserve", seats: ["A1", "A1"] }, 2),
  ));

test("stored snapshots reject malformed state", () => {
  assert.ok(d.savedState.safeParse(d.initial).success);
  assert.equal(d.savedState.safeParse({}).success, false);
});

test("the same chair can be sold independently for different screenings", () => {
  const s = d.apply(
    d.initial,
    { type: "reserve", show: "16:30", seats: ["A3"] },
    1,
  );
  const next = d.apply(s, { type: "reserve", show: "19:30", seats: ["A3"] }, 2);
  assert.equal(d.report(next, "16:30").available, 63);
  assert.equal(d.report(next, "19:30").available, 63);
  assert.equal(d.report(next, "22:30").available, 64);
});
