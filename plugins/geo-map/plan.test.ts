import { expect, test } from "bun:test";
import manifest from "./plugin.json";
import { creditOf, hitsOf, readPlan, readProposal, readSpot, stepsOf, suggest, totalOf, withOrder, without, withPlace, wayOf, wordsFor, writePlan } from "./src/plan.ts";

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
  expect(text.split("\n").length).toBeLessThan(30);
  const theirs = { type: "FeatureCollection", name: "Mine", summary: "Theirs", plan: { order: 3 }, features: [
    { type: "Feature", geometry: { type: "Polygon", coordinates: [] }, properties: { a: 1 } },
    { type: "Feature", id: 7, bbox: [1, 2, 3, 4], extra: true, geometry: { type: "Point", coordinates: [24.12345678, 60, 55] }, properties: { title: "Pier", from: 12 } },
    { type: "Feature", id: "x", geometry: { type: "Point", coordinates: [24, 61] }, properties: null },
  ] };
  const { wanderful: _, ...kept } = JSON.parse(writePlan(withPlace(readPlan(JSON.stringify(theirs)), place("n", 60, 24))));
  expect(kept).toEqual({ ...theirs, features: [...theirs.features, { type: "Feature", id: "n", geometry: { type: "Point", coordinates: [24, 60] }, properties: { name: "N" } }] });
  for (const bad of ["", "[]", '{"a":1}', "null"]) expect(() => readPlan(bad)).toThrow();
});

test("distances are estimates until there are directions, and directions go when their stops are parted", () => {
  const plan = three();
  expect(stepsOf(plan).map((step) => Math.round(step.straight))).toEqual([111, 56]);
  expect(totalOf(plan)).toBe("166.8 km in straight lines");
  const led = { ...plan, legs: [{ from: "a", to: "b", mode: "foot", by: "x.example", km: 120, min: 1500, line: [[24, 60], [26, 60]] as [number, number][] }, { from: "b", to: "c", mode: "foot", by: "x.example" }] };
  expect(totalOf(led)).toContain("120.0 km, 25h 0min by foot, from x.example. 1 of 2 legs have no directions");
  expect(withOrder(led, ["a", "c", "b"]).legs).toEqual([]);
  expect(without(led, "c").legs).toHaveLength(1);
  expect(suggest(plan)).toEqual(["a", "c", "b"]);
});

test("coordinates are read the ways people paste them", () => {
  expect(readSpot("60.1675, 24.9525")).toEqual({ lat: 60.1675, lng: 24.9525 });
  expect(readSpot("(33.9° S, 18.4° E)")).toEqual({ lat: -33.9, lng: 18.4 });
  expect(readSpot("-33.9 S, -70.6 W")).toEqual({ lat: -33.9, lng: -70.6 });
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

test("broken legs count as no directions, and broken places are kept but not used", () => {
  const leg = (more: object, coordinates: unknown) => ({ type: "Feature", geometry: { type: "LineString", coordinates }, properties: { leg: { from: "a", to: "b", mode: "foot", by: "x", ...more } } });
  const file = (one: object) => readPlan(JSON.stringify({ ...JSON.parse(writePlan(three())), features: [...JSON.parse(writePlan(three())).features, one] }));
  const good = [[24, 60], [26, 60]];
  for (const one of [leg({ km: "5", min: 1 }, good), leg({}, good), leg({ km: 1, min: 1 }, [[null, null], ["x", 1]]), leg({ km: 1, min: 1 }, "x")]) {
    expect(totalOf(file(one))).toBe("166.8 km in straight lines");
    expect(file(one).legs[0]!.line).toBeUndefined();
  }
  expect(totalOf(file(leg({ km: 1, min: 2 }, good)))).toContain("1.00 km, 2min");
  expect(file({ type: "Feature", geometry: { type: "Point", coordinates: ["a", 1] }, properties: {} }).rest).toHaveLength(1);
});

const point = (lat: number, lng: number, more: object = {}) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] }, properties: {}, ...more });
const collection = (...features: object[]) => JSON.stringify({ type: "FeatureCollection", features });

test("places without an id get the same one each time, and never one that is in the file", () => {
  const text = collection(point(60, 24), point(60, 25), point(60, 26, { id: "p1" }), point(60, 27, { id: "x" }), point(60, 28, { id: "x" }));
  const ids = readPlan(text).places.map((one) => one.id);
  expect(readPlan(text).places.map((one) => one.id)).toEqual(ids);
  expect([new Set(ids).size, ids[2], ids[3]]).toEqual([5, "p1", "x"]);
  expect(readProposal(readPlan(text), JSON.stringify({ order: [ids[1], ids[0]] }))!.unknown).toEqual([]);
});

test("a new name stays, also one that looks like a made-up one", () => {
  const plan = readPlan(collection(point(60, 24)));
  expect(plan.places[0]!.name).toBe("Place 1");
  expect(JSON.parse(writePlan(plan)).features[0].properties).toEqual({});
  const named = { ...plan, places: plan.places.map((one) => ({ ...one, name: "Place 42" })) };
  expect(readPlan(writePlan(named)).places[0]!.name).toBe("Place 42");
});

test("somebody else's lines are kept, whatever is written on them", () => {
  const line = { type: "Feature", id: 5, geometry: { type: "LineString", coordinates: [[24, 60], [25, 60]] }, properties: { leg: { from: "a", to: "b", mode: "foot", by: "survey" } } };
  expect(JSON.parse(writePlan(withPlace(readPlan(collection(line)), place("n", 60, 24)))).features[0]).toEqual(line);
});

test("the same proposal applied twice adds its places once", () => {
  const text = '{"order":["a","Pier"],"add":[{"name":"Pier","lat":60.1,"lng":24.5}]}';
  const once = readProposal(three(), text, "answer-1")!.plan;
  const twice = readProposal(readPlan(writePlan(once)), text, "answer-1")!.plan;
  expect([twice.places.length, twice.order]).toEqual([4, once.order]);
});

test("a total names every way of travel in it", () => {
  const leg = (from: string, to: string, mode: string) => ({ from, to, mode, by: "x", km: 1, min: 1, line: [[24, 60], [26, 60]] as [number, number][] });
  expect(totalOf({ ...three(), legs: [leg("a", "b", "foot"), leg("b", "c", "driving")] })).toContain("by foot and driving, from x");
});

test("what a service sends is used only when it is a place or an amount", () => {
  expect(hitsOf([null, { name: "X", lat: "", lon: null }, { name: "Y", lat: 999, lon: 0 }, { name: "Z", lat: "60.1", lon: "24.9" }]).map((one) => one.name)).toEqual(["Z"]);
  const way = (distance: unknown) => ({ routes: [{ distance, duration: 60, geometry: { coordinates: [[24, 60], [25, 60]] } }] });
  expect(wayOf(way(1500))).toMatchObject({ km: 1.5, min: 1 });
  for (const bad of [null, {}, way(null), way(""), way(-1)]) expect(wayOf(bad)).toBeUndefined();
});

test("OpenStreetMap is named when directions made from it are drawn, and only then", () => {
  const led = (by: string, line?: [number, number][]) => creditOf({ ...three(), legs: [{ from: "a", to: "b", mode: "foot", by, km: 1, min: 1, line }] });
  const line: [number, number][] = [[24, 60], [26, 60]];
  expect(led("routing.openstreetmap.de", line)).toBe("© OpenStreetMap contributors");
  expect([led("routing.openstreetmap.de"), led("<b>x</b>", line), creditOf(three())]).toEqual(["", "", ""]);
});

test("a file in the form that agents are told has its places and its route", () => {
  const order = /"wanderful": \{"order": \[(.*?)\]\}/.exec(manifest.attaches[0]!.agents!)![0].replace("ids of the stops", '"b", "a"');
  const spot = (id: string, name: string, at: number[]) => ({ type: "Feature", id, geometry: { type: "Point", coordinates: at }, properties: { name } });
  const plan = readPlan(`{"type": "FeatureCollection", ${order}, "features": ${JSON.stringify([spot("a", "Oodi", [24.938, 60.174]), spot("b", "Kiasma", [24.936, 60.172])])}}`);
  expect(plan.order.map((id) => plan.places.find((one) => one.id === id)!.name)).toEqual(["Kiasma", "Oodi"]);
  expect(plan.places[0]).toMatchObject({ lat: 60.174, lng: 24.938 });
});
