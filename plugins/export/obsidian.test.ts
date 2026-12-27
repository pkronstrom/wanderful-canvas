import { expect, test } from "bun:test";
import type { Board, BoardBox } from "../../src/plugin-api.ts";
import { canvasOf } from "./src/obsidian.ts";

const box = (id: string, more: Partial<BoardBox> = {}): BoardBox => ({ id, kind: "note", title: id, x: 0, y: 0, w: 250, h: 100, ...more });
const board = (boxes: BoardBox[], more: Partial<Board> = {}): Board => ({ project: "P", name: "Main", boxes, frames: [], lines: [], ...more });
type Node = { id: string; type: string; x: number; y: number; width: number; height: number; file?: string; url?: string; text?: string; label?: string };
const read = (made: string) => JSON.parse(made) as { nodes: Node[]; edges: { id: string; fromNode: string; fromSide: string; toNode: string; toSide: string }[] };
const card = (more: Partial<BoardBox>, others: BoardBox[] = []) => { const { id, x, y, width, height, ...rest } = read(canvasOf(board([box("a", more), ...others]))).nodes[0]!; return rest as object; };

test("notes and PDFs are the files themselves, whatever signs are in their names", () => {
  for (const path of ["Plan.md", "files/x.pdf", "conversations/Why.md", "Notes/What | why 100% [x] ^y.md"]) expect(card({ path, text: "words" })).toEqual({ type: "file", file: path });
});

test("pictures and videos are embedded, as Obsidian would change the size of a card and save", () => {
  expect(card({ kind: "image", path: "files/a photo & (1) [x] 5%.PNG" })).toEqual({ type: "text", text: "![](files/a%20photo%20&%20%281%29%20%5Bx%5D%205%25.PNG)" });
});

test("what Obsidian cannot show or reach is a card with its words", () => {
  for (const path of ["../Plan.md", ".wanderful/Plan.md", "a/.hidden/Plan.md", "Why #1.md"]) expect(card({ path, text: "# Plan" })).toEqual({ type: "text", text: "# Plan" });
  expect(card({ kind: "file", title: "data [1].csv", path: "files/data.csv", text: "a,b\n```\n" })).toEqual({ type: "text", text: "**data \\[1\\].csv**\n\n````\na,b\n```\n\n````" });
  expect(card({ kind: "hologram", title: "Ship", path: "Ship.holo" })).toEqual({ type: "text", text: "**Ship**" });
  expect((card({ text: "x".repeat(30_000) }) as { text: string }).text).toHaveLength(20_001);
});

test("a link is a link, also when its text is in a file, and only to the web", () => {
  expect(card({ kind: "link", address: "https://a.example/", path: "files/A.md", text: "found" })).toEqual({ type: "link", url: "https://a.example/" });
  expect(card({ kind: "link", title: "x", address: "javascript:alert(1)" })).toEqual({ type: "text", text: "**x**" });
});

test("a reference shows what it points to when that is here, and else its name", () => {
  const plan = box("plan", { path: "Plan.md", x: 900 });
  expect(card({ kind: "ref", title: "Plan", to: "plan" }, [plan])).toEqual({ type: "file", file: "Plan.md" });
  expect(card({ kind: "ref", title: "Far away" })).toEqual({ type: "text", text: "**Far away**" });
  expect(card({ kind: "ref", title: "Round", to: "b" }, [box("b", { kind: "ref", to: "a", x: 900 })])).toEqual({ type: "text", text: "**Round**" });
});

test("frames are groups under the cards, and lines leave where the other card is", () => {
  const boxes = [box("talk"), box("right", { x: 400 }), box("left", { x: -400 }), box("below", { x: 50, y: 300 })];
  const { nodes, edges } = read(canvasOf(board(boxes, {
    frames: [{ id: "f", title: "Area", x: -20.4, y: -20, w: 300.6, h: 200 }],
    lines: [{ from: "talk", to: "right", kind: "branch" }, { from: "left", to: "talk", kind: "given" }, { from: "talk", to: "below", kind: "made" }, { from: "below", to: "talk", kind: "given" }],
  })));
  expect(nodes[0]).toEqual({ id: "f", type: "group", label: "Area", x: -20, y: -20, width: 301, height: 200 });
  expect(edges.map(({ fromSide, toSide }) => [fromSide, toSide])).toEqual([["right", "left"], ["right", "left"], ["bottom", "top"], ["top", "bottom"]]);
  // Two lines between the same cards are two.
  expect(new Set(edges.map(({ id }) => id)).size).toBe(4);
});

test("low boxes are made higher to show something, but none over the next one", () => {
  const { nodes } = read(canvasOf(board([box("low", { h: 32 }), box("free", { h: 32, x: 400 }), box("next", { y: 44 }), box("guess", { y: 500, h: 300, guessed: true }), box("after", { y: 700 })])));
  expect(nodes.map(({ id, height }) => [id, height])).toEqual([["low", 36], ["free", 60], ["next", 100], ["guess", 192], ["after", 100]]);
});

test("what lies on another on the canvas does so here", () => {
  const { nodes } = read(canvasOf(board([box("under", { w: 600, h: 400 }), box("on", { x: 50, y: 100 })])));
  expect(nodes.map(({ height }) => height)).toEqual([400, 100]);
});

test("the file is as Obsidian writes it", () => {
  // Letter by letter what Obsidian 1.14 writes: if not, it saves the board when somebody only looks at it.
  const all = board([box("a", { path: "A.md" }), box("b", { x: 400, text: "two\nlines" })], { frames: [{ id: "f", title: "Area", x: 0, y: 0, w: 9, h: 9 }], lines: [{ from: "a", to: "b", kind: "given" }] });
  expect(canvasOf(all)).toBe(`{
	"nodes":[
		{"id":"f","type":"group","x":0,"y":0,"width":9,"height":9,"label":"Area"},
		{"id":"a","type":"file","file":"A.md","x":0,"y":0,"width":250,"height":100},
		{"id":"b","type":"text","text":"two\\nlines","x":400,"y":0,"width":250,"height":100}
	],
	"edges":[
		{"id":"given a b","fromNode":"a","fromSide":"right","toNode":"b","toSide":"left"}
	]
}`);
  expect(canvasOf(board([]))).toBe('{\n\t"nodes":[],\n\t"edges":[]\n}');
});

const COLOURED: Board = { project: "P", name: "Main", lines: [], boxes: [{ id: "a", kind: "note", title: "a", x: 0, y: 0, w: 250, h: 100, colour: "red" }], frames: [{ id: "f", title: "Area", x: -20, y: -20, w: 300, h: 200, colour: "blue" }] };
test("a colour stands where Obsidian writes it, or it would save the board again", () => {
  const made = canvasOf(COLOURED);
  expect(made).toContain('"height":200,"color":"#3d86d6","label":"Area"}');
  expect(made).toContain('"height":100,"color":"1"}');
  expect(canvasOf(board([box("a")]))).not.toContain("color");
});

test("a drawn line keeps its label, also from a frame", () => {
  const { edges } = read(canvasOf(board([box("a"), box("b", { x: 400 })], { frames: [{ id: "f", title: "Area", x: 900, y: 0, w: 90, h: 90 }], relations: [{ from: "a", to: "b", label: "backs" }, { from: "f", to: "b", plain: true }] })));
  expect(edges).toEqual([
    { id: "related a b", fromNode: "a", fromSide: "right", toNode: "b", toSide: "left", label: "backs" },
    { id: "related f b", fromNode: "f", fromSide: "left", toNode: "b", toSide: "right", toEnd: "none" },
  ] as never);
});
