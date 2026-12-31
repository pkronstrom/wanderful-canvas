import { expect, test } from "bun:test";
import { refInfo, usedOn } from "../src/page/refs.ts";
import { smallOf } from "../src/page/small.ts";
import type { MapState } from "../src/shared.ts";

const box = (id: string, more: object = {}) => ({ id, tab: "in", kind: "note", title: id, text: "words", removed: false, ...more });
const state = (more: object) => ({ tabs: [{ id: "in", name: "Inner" }, { id: "out", name: "Outer" }, { id: "gone", name: "Old", removed: true }], conversations: [], exchanges: [], items: [], frames: [], layout: [], ...more }) as unknown as MapState;

test("the small picture has the frames in the back, the boxes where they are, and their colours", () => {
  const all = smallOf(state({
    conversations: [{ id: "talk", tab: "in", removed: false }],
    items: [box("a", { colour: "red" }), box("folded", { text: "x\n".repeat(50) }), box("far", { tab: "out" }), box("binned", { removed: true })],
    frames: [{ id: "small", tab: "in", title: "", removed: false }, { id: "f", tab: "in", title: "Plan", removed: false, colour: "blue" }],
    layout: [{ id: "a", x: 10, y: 20, w: 300 }, { id: "folded", x: 400, y: 20, open: false }, { id: "talk", x: 0, y: 500, h: 200 }, { id: "f", x: 0, y: 0, w: 900, h: 400 }, { id: "small", x: 5, y: 5, w: 50, h: 50 }],
  }), "in");
  expect(all.map((one) => one.id)).toEqual(["f", "small", "talk", "a", "folded"]);
  expect(all[0]).toMatchObject({ what: "frame", tint: "blue", x: 0, y: 0, w: 900, h: 400 });
  expect(all[2]).toMatchObject({ what: "conversation", x: 0, y: 500, w: 330, h: 200 });
  expect(all[3]).toMatchObject({ what: "note", tint: "red", x: 10, y: 20, w: 300 });
  expect(all[4]!.h).toBeLessThan(50);
});

test("in the small picture a column stacks its boxes, a box without a place gets one, and a long note is no higher than it was made", () => {
  const all = new Map(smallOf(state({
    items: [box("one"), box("two"), box("lost"), box("long", { text: "x\n".repeat(500) })],
    frames: [{ id: "c", tab: "in", title: "", removed: false, boxes: ["two", "one", "elsewhere"] }],
    layout: [{ id: "c", x: 100, y: 100, w: 288, h: 96 }, { id: "one", x: 0, y: 0 }, { id: "long", x: 900, y: 0, h: 300 }],
  }), "in").map((one) => [one.id, one]));
  const [c, one, two] = [all.get("c")!, all.get("one")!, all.get("two")!];
  expect(two.x).toBe(112);
  expect(one.y).toBeGreaterThan(two.y + two.h);
  expect(c.y + c.h).toBeGreaterThanOrEqual(one.y + one.h);
  expect(Number.isFinite(all.get("lost")!.x)).toBe(true);
  expect(all.get("long")!.h).toBe(300);
  expect(smallOf(state({}), "in")).toEqual([]);
});

test("the box of a canvas has its picture, and the canvas knows where it is used", () => {
  const whole = state({ items: [box("a"), box("r", { tab: "out", kind: "ref", text: "canvas/in" }), box("self", { kind: "ref", text: "canvas/in" }), box("old", { tab: "gone", kind: "ref", text: "canvas/in" }), box("bin", { tab: "out", kind: "ref", text: "canvas/in", removed: true })] });
  expect(refInfo(whole, whole.items[1]!)).toMatchObject({ what: "canvas", gone: false, shapes: [{ id: "a" }, { id: "self" }] });
  expect(usedOn(whole, "in")).toEqual([["in", [{ id: "r", canvas: "Outer" }]]]);
  expect(usedOn(whole, "out")).toEqual([]);
});
