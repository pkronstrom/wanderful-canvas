import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { markOf, whichOf } from "../src/marks.ts";
import { hits, outline, pulled, readSvg, type Stroke, thinned, toSvg } from "../src/page/strokes.ts";
import type { Drawn } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const look: Drawn = { colour: "#d3302f", size: 5, points: [[10, 10, 0.5], [110, 60, 0.5]], shape: "rect" };
const pin = { kind: "pin", x: 5, y: 6, colour: "#d3302f", size: 16, text: "Why this?", near: "The coast route", down: 0.5, from: 6 };

test("marks keep their place after a restart, and removed ones are not sent but come back with undo", async () => {
  const tab = p.map().tabs[0]!.id;
  await p.project.setMarks([{ id: "a", tab, look }, { id: "b", tab, on: p.id, look: pin }]);
  await p.project.setMarks([{ id: "a", tab, look, removed: true }]);
  await p.project.close();
  p = await openProject(base);
  expect(p.map().marks).toEqual([{ id: "b", tab, on: p.id, look: pin, removed: false }] as never);
  await p.project.setMarks([{ id: "a", tab, look }]);
  expect(p.map().marks.map((one) => one.id).sort()).toEqual(["a", "b"]);
});

test("a mark stays on its box and canvas, and never goes on something that is not there", async () => {
  const tab = p.map().tabs[0]!.id;
  await p.project.addTab("other-canvas", "Other");
  await p.project.conversation(p.fake.model, "other-canvas");
  await p.project.setMarks([{ id: "b", tab: "other-canvas", on: p.id, look: pin }]);
  await p.project.setMarks([{ id: "b", tab: "other-canvas", look: { ...pin, text: "New" } }]);
  expect(p.map().marks).toMatchObject([{ id: "b", tab, on: p.id, look: { text: "New" } }]);
  await expect(p.project.setMarks([{ id: "c", tab, on: "nothing", look: pin }])).rejects.toThrow("not there");
  await expect(p.project.setMarks([{ id: "d", tab: "nowhere", look }])).rejects.toThrow("removed");
  expect(p.map().marks.length).toBe(1);
});

test("removed marks do not count for the most there can be, and taking away always works", async () => {
  const tab = p.map().tabs[0]!.id;
  const many = (from: number, count: number, removed = false) => Array.from({ length: count }, (_, i) => ({ id: `m${from + i}`, tab, look, removed }));
  for (let at = 0; at < 5000; at += 500) await p.project.setMarks(many(at, 500));
  await expect(p.project.setMarks(many(5000, 1))).rejects.toThrow("5000");
  await p.project.setMarks(many(0, 2, true));
  await p.project.setMarks(many(5000, 2));
  await expect(p.project.setMarks(many(0, 1))).rejects.toThrow("5000");
});

test("a mark finds its words again, also when others say the same or more was written behind them", () => {
  const all = ["Yes.", "The coast route is longer", "Yes.", "No."];
  expect([whichOf(all, { near: "Yes." }), whichOf(all, { near: "Yes.", nth: 1 }), whichOf(all, { near: "Yes.", nth: 7 }), whichOf(all, { near: "The coast route" }), whichOf(all, { near: "N" }), whichOf(all, {})]).toEqual([0, 2, 2, 1, -1, -1]);
});

test("a line of many small steps stays a line", () => {
  const slow = Array.from({ length: 241 }, (_, i): [number, number, number] => [i * 0.25, 0, 0.5]);
  const kept = thinned(slow);
  expect([kept.length > 100, kept.at(-1)![0] > 59.5, thinned([[1, 1, 1], [1, 1, 1]]).length]).toEqual([true, true, 1]);
});

test("only what belongs in a mark is taken from a page", () => {
  const mark = (look: unknown, more = {}) => () => markOf({ id: "a", tab: "t", look, ...more });
  expect(mark({ ...look, onclick: "x" }, { by: "me" })()).toEqual({ id: "a", tab: "t", look, removed: false });
  expect(mark({ ...pin, near: 5, down: 7, spot: "x".repeat(900) })().look).toEqual({ kind: "pin", x: 5, y: 6, colour: "#d3302f", size: 16, text: "Why this?", spot: "x".repeat(100) });
  expect(mark({ ...look, exchange: "e", down: 0, from: 4, nth: 3 })().look).toEqual({ ...look, exchange: "e", down: 0, from: 4 });
  expect(mark({ ...pin, nth: 2, exchange: "e" })().look).toEqual({ ...pin, nth: 2, exchange: "e" } as never);
  for (const bad of [
    { ...look, colour: "url(#x)" }, { ...look, colour: "red" }, { ...look, size: 0 }, { ...look, size: Infinity }, { ...look, points: [] }, { ...look, points: [[1, 2, NaN], [1, 2, 3]] },
    { ...look, points: [[1, 2, 3]] }, { ...look, shape: "star" }, { ...look, shape: undefined, points: Array(4001).fill([1, 1, 1]) }, { ...pin, text: " " }, { ...pin, x: "1" }, { ...pin, kind: "page" }, null, "x",
  ]) expect(mark(bad)).toThrow();
  expect(mark(look, { id: '"><b>' })).toThrow();
  expect(mark(look, { on: 5 })).toThrow();
});

test("shapes are kept in a sketch's file, and the eraser takes their lines and not what is inside", () => {
  const shapes = (["line", "arrow", "rect", "ellipse"] as const).map((shape): Stroke => ({ ...look, id: shape, shape }));
  expect(readSvg(toSvg(shapes))).toEqual(shapes);
  for (const one of shapes) expect(outline(one)).toMatch(/^M[-\d. MLAZ]+Z$/);
  const at = (x: number, y: number) => shapes.filter((one) => hits(one, x, y, 2)).map((one) => one.id);
  expect([at(60, 10), at(60, 35), at(10, 35), at(30, 33)]).toEqual([["rect", "ellipse"], ["line", "arrow"], ["rect", "ellipse"], []]);
  // A point alone and no size at all are no trouble.
  expect(outline({ ...look, shape: "arrow", points: [[5, 5, 1], [5, 5, 1]] })).not.toContain("NaN");
});

test("Shift makes a square of a rectangle in every direction, and leaves a line alone", () => {
  expect([pulled(look, [40, 20], true), pulled(look, [-30, 20], true), pulled(look, [40, 20], false), pulled({ ...look, shape: "line" }, [40, 20], true)]).toEqual([[40, 40], [-30, 50], [40, 20], [40, 20]]);
});
