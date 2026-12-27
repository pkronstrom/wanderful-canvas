import { expect, test } from "bun:test";
import type { Board, BoardBox } from "../../src/plugin-api.ts";
import { sceneOf } from "./src/excalidraw.ts";
import { roomy } from "./src/roomy.ts";
import { readable } from "./src/text.ts";

const box = (id: string, more: Partial<BoardBox> = {}): BoardBox => ({ id, kind: "note", title: id, x: 0, y: 0, w: 250, h: 100, ...more });
const board = (boxes: BoardBox[], more: Partial<Board> = {}): Board => ({ project: "P", name: "Main", boxes, frames: [], lines: [], ...more });
type El = { id: string; type: string; x: number; y: number; width: number; height: number; text?: string; originalText?: string; containerId?: string; frameId: string | null; link: string | null; boundElements: { id: string }[] | null; startBinding?: { elementId: string }; endBinding?: { elementId: string }; points?: number[][]; strokeStyle: string };
const read = (one: Board) => (JSON.parse(sceneOf(one)) as { elements: El[] }).elements;

test("what is below a box that grows moves down with the same gap, in rows, and frames grow", () => {
  const { boxes, frames } = roomy(board([box("grows"), box("beside", { x: 300, y: 20 }), box("below", { y: 130 }), box("row", { x: 300, y: 130 }), box("last", { y: 400 })], { frames: [{ id: "f", title: "", x: -10, y: -10, w: 600, h: 260 }] }), ({ id }) => (id === "grows" ? 300 : 10));
  expect(boxes.map(({ id, y, h }) => [id, y, h])).toEqual([["grows", 0, 300], ["beside", 20, 100], ["below", 330, 100], ["row", 330, 100], ["last", 600, 100]]);
  expect(frames.map(({ y, h }) => [y, h])).toEqual([[-10, 460]]);
});

test("nothing moves when all fits, and boxes that lie on each other stay so", () => {
  const one = board([box("a", { h: 300 }), box("b", { x: 20, y: 50 })]);
  expect(roomy(one, () => 0)).toEqual(one);
});

test("many boxes are quick", () => {
  const many = board(Array.from({ length: 2000 }, (_, at) => box(`b${at}`, { y: at * 120 })));
  const start = performance.now();
  expect(roomy(many, () => 200).boxes.at(-1)!.y).toBe(1999 * 220);
  expect(performance.now() - start).toBeLessThan(3000);
});

test("all words of a box fit in it", () => {
  const text = `# Plan\n${"Many words about the **pond**. ".repeat(60)}\n- one\n- two`;
  const [rect, words] = read(board([box("a", { title: "Plan", text })]));
  expect(words).toMatchObject({ containerId: "a", type: "text" });
  expect(words!.originalText).toStartWith("Plan\n\nMany words about the pond.");
  expect(words!.originalText).toEndWith("• one\n• two");
  expect(words!.text!.replace(/\s+/g, "")).toBe(words!.originalText!.replace(/\s+/g, ""));
  expect(words!.y + words!.height).toBeLessThanOrEqual(rect!.y + rect!.height);
});

test("arrows hold on to both boxes, and the boxes know them", () => {
  const all = read(board([box("a"), box("b", { x: 400 }), box("c", { y: 300 })], { lines: [{ from: "a", to: "b", kind: "branch" }, { from: "c", to: "a", kind: "given" }] }));
  const arrows = all.filter(({ type }) => type === "arrow");
  expect(arrows.map((one) => [one.startBinding!.elementId, one.endBinding!.elementId, one.x, one.y, one.points![1], one.strokeStyle])).toEqual([["a", "b", 250, 50, [150, 0], "solid"], ["c", "a", 125, 300, [0, -200], "dashed"]]);
  expect(all.find(({ id }) => id === "a")!.boundElements!.map(({ id }) => id)).toEqual(["a text", "branch a b", "given c a"]);
});

test("only what is wholly in a frame belongs to it, and only web addresses are links", () => {
  const all = read(board([box("in", { address: "https://a.example/" }), box("over", { x: 200, address: "javascript:alert(1)" })], { frames: [{ id: "f", title: "Area", x: -10, y: -10, w: 300, h: 200 }] }));
  expect(all.filter(({ type }) => type === "rectangle").map(({ id, frameId, link }) => [id, frameId, link])).toEqual([["in", "f", "https://a.example/"], ["over", null, null]]);
  expect(all.at(-1)).toMatchObject({ type: "frame", name: "Area" });
  expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
});

test("the same board gives the same file, and Markdown becomes words", () => {
  expect(sceneOf(board([box("a")]))).toBe(sceneOf(board([box("a")])));
  expect(readable("---\na: b\n---\n# T\n\n\n\n* one *two*\n```js\nx * 2\n```\n> [three](https://a.example)")).toBe("T\n\n• one two\n\nx * 2\n\nthree");
});

test("a coloured note is light enough for its words, and a frame has a coloured edge", () => {
  const made = JSON.parse(sceneOf(board([box("a", { colour: "red" }), box("b", { x: 400 })], { frames: [{ id: "f", title: "Area", x: -20, y: -20, w: 300, h: 200, colour: "blue" }] }))) as { elements: { id: string; backgroundColor: string; strokeColor: string }[] };
  const of = (id: string) => made.elements.find((one) => one.id === id)!;
  expect([of("a").backgroundColor, of("b").backgroundColor, of("f").strokeColor]).toEqual(["#f8dad7", "#ffffff", "#3d86d6"]);
});

test("a drawn line holds its label, and a frame at its end knows of it", () => {
  const all = read(board([box("a"), box("b", { x: 400 })], { frames: [{ id: "f", title: "Area", x: 900, y: 0, w: 90, h: 90 }], relations: [{ from: "a", to: "b", label: "backs" }, { from: "f", to: "b", plain: true }] }));
  const one = (id: string) => all.find((element) => element.id === id) as unknown as Record<string, unknown>;
  expect(one("related a b text")).toMatchObject({ type: "text", text: "backs", containerId: "related a b" });
  expect(one("related a b")).toMatchObject({ endArrowhead: "arrow", boundElements: [{ id: "related a b text", type: "text" }] });
  expect(one("related f b")).toMatchObject({ endArrowhead: null, boundElements: null });
  expect(one("f")).toMatchObject({ boundElements: [{ id: "related f b", type: "arrow" }] });
});
