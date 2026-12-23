import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { withLock } from "../src/lock.ts";
import { isPeek, ownLines } from "../src/page/bare.ts";
import { align, besidePin, type Box, covers, isOn, piled, place, putDown, type Rect, restack, settle, zIndexOf } from "../src/page/layout.ts";
import { keptBy } from "../src/page/model.ts";
import { apart } from "../src/page/quote.ts";
import { folders, openProject } from "./helpers.ts";

const at = (x: number, y: number, w = 200, h = 100): Rect => ({ x, y, w, h });
const map = (all: Record<string, Rect>) => new Map(Object.entries(all));

test("to the front and to the back: over and under all others, and several keep their order", () => {
  const boxes = [{ id: "a" }, { id: "b", z: 2 }, { id: "c" }, { id: "d", z: -3 }];
  expect([...restack(new Set(["a"]), boxes, "front")]).toEqual([["a", 3]]);
  expect([...restack(new Set(["c"]), boxes, "back")]).toEqual([["c", -4]]);
  // From the lowest: d, a, b.
  expect([...restack(new Set(["b", "a", "d"]), boxes, "back")]).toEqual([["d", -3], ["a", -2], ["b", -1]]);
  expect([...restack(new Set(["b", "a"]), boxes, "front")]).toEqual([["a", 1], ["b", 2]]);
  expect([zIndexOf(undefined), zIndexOf(0), zIndexOf(-2), zIndexOf(1)! > 6]).toEqual([undefined, undefined, -2, true]);
});

test("a box put on another lies over it, and is an ordinary one again on free ground", () => {
  const before = map({ picture: at(0, 0, 800, 600), note: at(1000, 0) });
  const put = (rect: Rect, z?: number) => putDown(map({ note: rect }), before, [{ id: "picture", z: 4 }, { id: "note", z }]).get("note");
  expect(put(at(100, 100))).toBe(5);
  expect(put(at(1000, 300), 7)).toBeUndefined();
  // On the background it needs no layer, but it stays where it is.
  expect(putDown(map({ note: at(100, 100) }), before, [{ id: "picture", z: -1 }, { id: "note" }]).get("note")).toBe(0);
  // The background stays that, wherever it goes.
  expect(putDown(map({ picture: at(900, 0, 800, 600) }), before, [{ id: "picture", z: -1 }, { id: "note" }]).get("picture")).toBe(-1);
});

test("a box with others on it does not come up through them when it is moved", () => {
  const before = map({ picture: at(0, 0, 800, 600), note: at(100, 100), other: at(900, 0) });
  const boxes = [{ id: "picture" }, { id: "note", z: 1 }, { id: "other" }];
  expect(putDown(map({ picture: at(24, 0, 800, 600) }), before, boxes).get("picture")).toBe(0);
  expect(putDown(map({ picture: at(150, 0, 800, 600) }), before, boxes).get("picture")).toBe(0);
  // Moved together, they keep their order.
  const both = putDown(map({ picture: at(500, 0, 800, 600), note: at(600, 100) }), before, boxes);
  expect(both.get("note")!).toBeGreaterThan(both.get("picture")!);
});

test("a little too close is not on it, right over it is, also for a closed box", () => {
  expect(isOn(at(190, 0), at(0, 0))).toBe(false);
  expect(isOn(at(150, 50), at(0, 0))).toBe(true);
  expect(isOn(at(0, 80, 200, 30), at(0, 0))).toBe(true);
});

test("what was put over or under others, or locked, is not pushed when something grows. Ordinary boxes are", () => {
  const grown = map({ talk: at(0, 0, 300, 900), on: at(50, 200), locked: at(0, 500), below: at(0, 700) });
  const settled = settle(grown, undefined, new Set(["on", "locked"]));
  expect([settled.get("on"), settled.get("locked"), settled.get("talk")]).toEqual([grown.get("on"), grown.get("locked"), grown.get("talk")]);
  expect(settled.get("below")!.y).toBeGreaterThan(900);
});

test("a new box keeps clear of others, but may lie on the background", () => {
  const boxes: Box[] = [{ id: "sea", w: 4000, h: 3000, at: { x: 0, y: 0 }, z: -1 }, { id: "talk", w: 300, h: 200, at: { x: 100, y: 100 } }, { id: "wall", w: 300, h: 200, at: { x: 510, y: 50 } }, { id: "branch", parent: "talk", w: 300, h: 100 }];
  expect(place(boxes).get("branch")).toMatchObject({ x: 510, y: 262 });
  expect(place(boxes.map((box) => ({ ...box, z: undefined }))).get("branch")!.y).toBeGreaterThan(3000);
});

test("lining up does not pull apart what lay on each other", () => {
  const lined = align(map({ picture: at(0, 0, 400, 400), note: at(100, 100), low: at(300, 380) }), "x");
  expect(lined.get("note")).toEqual(at(0, 100));
  expect(lined.get("low")).toEqual(at(0, 380));
  expect([...piled(map({ a: at(0, 0), b: at(100, 50), c: at(500, 0) }))]).toEqual(["a", "b"]);
});

test("a locked box keeps its place and size until it is unlocked in so many words", () => {
  const known = { id: "a", x: 1, y: 2, w: 300, open: true, locked: true };
  expect(withLock(known, { id: "a", x: 50, y: 50, w: 100, open: false, z: 3 })).toEqual({ ...known, z: 3 });
  expect(withLock(known, { ...known, x: 50, locked: false })).toEqual({ ...known, x: 50, locked: undefined });
  expect(withLock(undefined, { id: "a", x: 1 })).toEqual({ id: "a", x: 1 });
});

test("without frames there are no lines, but for those of the chosen box and the way to it", () => {
  const lines = [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "a", to: "x" }, { from: "note", to: "c" }].map((line) => ({ ...line, lit: false }));
  const ends = (active: string, way: string[]) => ownLines(lines, active, new Set(way)).map((line) => line.from + line.to);
  expect(ends("", [])).toEqual([]);
  expect(ends("c", ["a", "b", "c"])).toEqual(["ab", "bc", "notec"]);
  expect(ends("note", [])).toEqual(["notec"]);
  const key = (key: string, held = {}) => isPeek({ key, ctrlKey: false, metaKey: false, shiftKey: false, ...held });
  expect([key("Alt"), key("Alt", { metaKey: true }), key("AltGraph"), key("2")]).toEqual([true, false, false, false]);
});

let base: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const layout = (id: string) => p.map().layout.find((node) => node.id === id);

test("layers and locks are there after a restart, and the server moves and removes nothing that is locked", async () => {
  await p.project.addItem({ id: "note-1", kind: "note", text: "Stay" });
  await p.project.setLayout([{ id: "note-1", x: 10, y: 20, w: 300, z: -2, locked: true }], "page");
  await p.project.close();
  p = await openProject(base);
  expect(layout("note-1")).toMatchObject({ x: 10, y: 20, w: 300, z: -2, locked: true });
  await p.project.setLayout([{ id: "note-1", x: 500, y: 20, w: 100, z: 4 }], "an older page");
  expect(layout("note-1")).toMatchObject({ x: 10, w: 300, z: 4, locked: true });
  await expect(p.project.removeItem("note-1", true)).rejects.toThrow("“Stay” is locked, so it stays. Unlock it first");
  await expect(p.project.trashItem("note-1")).rejects.toThrow("is locked");
  expect(p.map().items[0]!.removed).toBe(false);
  // What is in it can change.
  await p.project.editItem("note-1", "Other words", p.map().items[0]!.stamp);
  expect(p.map().items[0]!.text).toBe("Other words");
  await p.project.setLayout([{ ...layout("note-1")!, x: 500, locked: false }], "page");
  await p.project.removeItem("note-1", true);
  expect([layout("note-1")!.x, layout("note-1")!.locked, p.map().items[0]!.removed]).toEqual([500, undefined, true]);
});

test("a locked branch also keeps the conversation it came from", async () => {
  await p.ask("One");
  const { id: exchange } = await p.ended();
  await p.project.branch({ id: "branch-1", from: exchange, questionId: "q-1", question: "Two" });
  await p.until("the branch to end", () => p.view("branch-1").exchanges[0]?.closed);
  await p.project.setLayout([{ id: "branch-1", x: 0, y: 0, locked: true }], "page");
  const kept = keptBy((id) => id === "branch-1", p.map().conversations, p.map().exchanges);
  expect([...kept].map(([id, why]) => [id, why.id])).toEqual([["branch-1", "branch-1"], [p.id, "branch-1"]]);
  await expect(p.project.remove(p.id)).rejects.toThrow("is locked");
  expect(p.map().conversations.some((one) => one.removed)).toBe(false);
  await p.project.setLayout([{ id: "branch-1", locked: false }], "page");
  expect((await p.project.remove(p.id)).length).toBe(2);
});

test("the answer to a comment goes right beside its pin, or beside the box that the pin is on, and never over another", () => {
  const size = { w: 330, h: 120 };
  // The pin is on a map at the back, or on the canvas: right there.
  expect(besidePin({ x: 500, y: 400 }, size, undefined, [])).toEqual({ x: 548, y: 376, ...size });
  // On an ordinary box: past its edge, at the height of the pin.
  const box = at(0, 0, 800, 900);
  expect(besidePin({ x: 500, y: 400 }, size, box, [box])).toEqual({ x: 910, y: 376, ...size });
  const other = at(540, 350, 330, 200);
  const near = besidePin({ x: 500, y: 400 }, size, undefined, [other]);
  expect([covers(near, other), Math.hypot(near.x - 548, near.y - 376) < 400]).toEqual([false, true]);
});

test("a question is shown without what it quotes at its start", () => {
  expect(apart("> The spot\n> (from “a.png”)\n\nWhat is it?\n> mine")).toEqual({ along: "The spot\n(from “a.png”)", said: "What is it?\n> mine" });
  for (const whole of ["Just this", "> only a quote", "First\n> then a quote"]) expect(apart(whole)).toEqual({ along: "", said: whole });
});
