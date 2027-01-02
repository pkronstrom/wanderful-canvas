import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import read from "./src/read.ts";

const words = (name: string, text: string) => read({ name, bytes: new TextEncoder().encode(text) }).text;
const point = (id: string, name: string, lng: number, lat: number) => ({ type: "Feature", id, geometry: { type: "Point", coordinates: [lng, lat] }, properties: { name } });
const map = (features: object[], more: object = {}) => JSON.stringify({ type: "FeatureCollection", ...more, features });

test("a route is told by its stops in their order, without coordinates", () => {
  const text = words("Trip.geojson", map([point("a", "Harbour", 24.95, 60.16), point("b", "Old *town*", 25.66, 60.39), point("c", "Café", 24.9, 60.2), { type: "Feature", geometry: { type: "LineString", coordinates: [[24, 60], [25, 61]] }, properties: { name: "River" } }], { wanderful: { order: ["b", "a"] } }));
  expect(text).toStartWith("# Trip\n\nA map with 2 stops, 1 other place, 1 line. The route: 46.8 km in straight lines.");
  expect(text).toContain("## Stops in their order\n\n1. Old \\*town\\* (46.8 km in a straight line to the next)\n2. Harbour\n\n## Not on the route\n\n- Café\n\n## Lines and areas\n\n- River (line)");
  expect(text).not.toMatch(/24\.9|60\.1/);
});

test("directions say how far and how long", () => {
  const leg = { type: "Feature", geometry: { type: "LineString", coordinates: [[24, 60], [25, 61]] }, properties: { leg: { from: "a", to: "b", mode: "bike", by: "x.example", km: 12.34, min: 61 } } };
  expect(words("T.geojson", map([point("a", "A", 24, 60), point("b", "B", 25, 61), leg], { wanderful: { order: ["a", "b"] } }))).toContain("1. A (12.3 km, 1h 1min bike to the next)\n2. B");
});

test("a map of somebody else, an empty one, a long one and none", () => {
  expect(words("x.geojson", map([point("a", "A", 1, 2)]))).toBe("# x\n\nA map with 1 place.\n\n## Places\n\n- A");
  expect(words("x.geojson", map([]))).toBe("# x\n\nAn empty map.");
  const long = words("x.geojson", map(Array.from({ length: 1000 }, (_, at) => point(`${at}`, `Stop ${at}`, 1, 2))));
  expect(long).toContain("- Stop 299\n\n700 more.");
  expect(long).not.toContain("Stop 300");
  for (const name of ["x.geojson", "x.gpx"]) expect(() => words(name, "nothing")).toThrow();
});

test("a recording says when, how far, how long and how high", () => {
  const at = (north: number, ele: number, minute: number) => `<trkpt lat="${60 + north / 111.195}" lon="24"><ele>${ele}</ele><time>2026-07-01T10:${String(minute).padStart(2, "0")}:00Z</time></trkpt>`;
  const text = words("Hill.gpx", `<gpx><wpt lat="60" lon="24"><name>Hut</name></wpt><trk><name>Morning</name><trkseg>${Array.from({ length: 31 }, (_, one) => at(one / 10, 100 + one * 5, one)).join("")}</trkseg></trk></gpx>`);
  expect(text).toStartWith("# Hill\n\nRecorded on 2026-07-01. 3.00 km");
  for (const part of ["30min from start to end", "Its name: Morning.", "## Places\n\n- Hut"]) expect(text).toContain(part);
  expect(text).not.toContain("111");
  expect(words("x.gpx", "<gpx></gpx>")).toBe("# x\n\nThere is no way and no place in it.");
});

test("the built script needs nothing that the sealed process does not have", () => {
  // Numbers and dates in the form of a language throw there, and work here.
  expect(readFileSync(join(import.meta.dir, "dist/read.js"), "utf8")).not.toMatch(/toLocale(String|DateString|TimeString)|Intl\./);
});
