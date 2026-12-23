import { expect, test } from "bun:test";
import { readPlan, readProposal, readSpot, stepsOf, suggest, totalOf, withOrder, without, withPlace, wordsFor, writePlan } from "./src/plan.ts";

const empty = () => readPlan('{"type":"FeatureCollection","features":[]}');
const place = (id: string, lat: number, lng: number) => ({ id, name: id.toUpperCase(), lat, lng });
const three = () => [place("a", 60, 24), place("b", 60, 26), place("c", 60, 25)].reduce((plan, one) => withPlace(plan, one), empty());

test("what is written is read again the same, with a summary first and foreign parts kept", () => {
  const plan = { ...three(), legs: [{ from: "a", to: "b", mode: "foot", by: "x", km: 3, min: 30, line: [[24, 60], [26, 60]] as [number, number][] }] };
  const text = writePlan(plan);
  const again = readPlan(text);
  expect(writePlan(again)).toBe(text);
  expect([again.order, again.legs]).toEqual([plan.order, plan.legs]);
  expect(text.indexOf("1. A (60, 24)")).toBeLessThan(150);
  const foreign = readPlan(JSON.stringify({ type: "FeatureCollection", name: "Mine", features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [] }, properties: { a: 1 } }, { type: "Feature", geometry: { type: "Point", coordinates: [24, 60, 5] }, properties: { title: "Pier", depth: 3 } }] }));
  const kept = JSON.parse(writePlan(foreign));
  expect([kept.name, kept.features[1].properties, kept.features[0].properties]).toEqual(["Mine", { a: 1 }, { name: "Pier", depth: 3 }]);
  for (const bad of ["", "[]", '{"a":1}', "null"]) expect(() => readPlan(bad)).toThrow();
});

test("distances are estimates until there are directions, and directions go when their stops are parted", () => {
  const plan = three();
  expect(stepsOf(plan).map((step) => Math.round(step.straight))).toEqual([111, 56]);
  expect(totalOf(plan)).toBe("166.8 km in straight lines");
  const led = { ...plan, legs: [{ from: "a", to: "b", mode: "foot", by: "x.example", km: 120, min: 1500, line: [[24, 60], [26, 60]] as [number, number][] }, { from: "b", to: "c", mode: "foot", by: "x.example" }] };
  expect(totalOf(led)).toContain("120.0 km, 1500 min by foot, from x.example. 1 of 2 legs have no directions");
  expect(withOrder(led, ["a", "c", "b"]).legs).toEqual([]);
  expect(without(led, "c").legs).toHaveLength(1);
  expect(suggest(plan)).toEqual(["a", "c", "b"]);
});

test("coordinates are read the ways people paste them", () => {
  expect(readSpot("60.1675, 24.9525")).toEqual({ lat: 60.1675, lng: 24.9525 });
  expect(readSpot("(33.9° S, 18.4° E)")).toEqual({ lat: -33.9, lng: 18.4 });
  for (const none of ["Pier 7, Helsinki", "95, 10", "60", ""]) expect(readSpot(none)).toBeUndefined();
});

test("a proposal is a preview that says what it does not know", () => {
  const plan = three();
  const made = readProposal(plan, '{"order":["c","Pier","a","zoo","c"],"add":[{"name":"Pier","lat":60.1,"lng":24.5},{"name":"Nowhere","lat":200,"lng":0}],"why":"Shorter"}')!;
  expect(made.plan.order.map((id) => made.plan.places.find((one) => one.id === id)!.name)).toEqual(["C", "Pier", "A"]);
  expect([made.unknown, made.why, plan.order]).toEqual([["zoo"], "Shorter", ["a", "b", "c"]]);
  for (const bad of ["", "null", "{}", '{"order":"a"}', '{"order":["zoo"]}']) expect(readProposal(plan, bad)).toBeUndefined();
  expect(wordsFor(plan, new Set(["b"])).text).toContain("b | B | 60, 26");
  expect(wordsFor(plan, new Set(["b"])).text).not.toContain("c | C");
});
