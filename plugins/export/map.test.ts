import { expect, test } from "bun:test";
import type { Board, BoardBox } from "../../src/plugin-api.ts";
import { mapOf } from "./src/map.ts";
import { linesOf, plain, safe, widthOf } from "./src/text.ts";

const box = (id: string, more: Partial<BoardBox> = {}): BoardBox => ({ id, kind: "note", title: id, x: 0, y: 0, w: 250, h: 100, ...more });
const board = (boxes: BoardBox[], more: Partial<Board> = {}): Board => ({ project: "P", name: "Main", boxes, frames: [], lines: [], ...more });
const textsOf = (svg: string) => [...svg.matchAll(/<text class="([^"]+)"[^>]*>([^<]*)</g)].map(([, kind, text]) => [kind, text]);

test("a box has its title and first words, and not the title twice", () => {
  expect(textsOf(mapOf(board([box("a", { title: "Garden pond", text: "# Garden pond\nDig **deep**, see [this](https://a.example)." })])))).toEqual([["title", "Garden pond"], ["words", "Dig deep, see this."]]);
  expect(textsOf(mapOf(board([box("a", { title: "Page", kind: "link", address: "https://www.a.example/x" })])))).toEqual([["title", "Page"], ["words", "a.example"]]);
  expect(textsOf(mapOf(board([box("a", { text: "words", closed: true, h: 32 })])))).toEqual([["title", "a"]]);
  expect(textsOf(mapOf(board([box("a", { kind: "hologram", title: "Ship" })])))).toEqual([["title", "Ship"]]);
});

test("words from anywhere are only words", () => {
  const evil = `</text></svg><script>alert(1)</script><a href="javascript:x" onload='y'>&amp;]]>\u0000\u000b\ud800`;
  const svg = mapOf(board([box("a", { title: evil, text: evil, w: 2000, h: 400 }), box("b", { kind: `" onload="alert(1)`, x: 2100 })], { project: evil, name: evil, frames: [{ id: "f", title: evil, x: -10, y: -10, w: 3000, h: 500 }] }));
  expect(new Set([...svg.matchAll(/<\/?([a-z]+)/gi)].map(([, name]) => name))).toEqual(new Set(["svg", "title", "style", "defs", "marker", "path", "rect", "text"]));
  expect(svg).not.toMatch(/<[^>]*\son\w+=/);
  expect(svg).not.toMatch(/[\u0000-\u0008\u000b\ud800]/);
  expect(svg).not.toMatch(/&(?!(amp|lt|gt|quot);)/);
  expect(safe("a & b")).toBe("a &amp; b");
});

test("words are cut to fit, also long ones and those with wide signs", () => {
  for (const text of ["one two three four five six seven eight nine ten", "x".repeat(400), "池を掘る".repeat(40), "👩‍👩‍👧 ".repeat(40)]) {
    const lines = linesOf(text, 100, 14, 3);
    expect(lines).toHaveLength(3);
    expect(lines[2]).toEndWith("…");
    for (const line of lines) expect(widthOf(line, 14)).toBeLessThanOrEqual(100);
  }
  expect(linesOf("short", 100, 14, 3)).toEqual(["short"]);
  expect(linesOf("short", 100, 14, 0)).toEqual([]);
  expect(linesOf("", 100, 14, 3)).toEqual([]);
});

test("a sign of several parts stays whole", () => {
  expect(linesOf("👩‍👩‍👧👍🏽🇫🇮e\u0301", 1, 14, 9)).toEqual(["👩‍👩‍👧", "👍🏽", "🇫🇮", "e\u0301"]);
});

test("Markdown loses its signs, but words with such signs keep them", () => {
  expect(plain("---\na: b\n---\n# T\n- one\n1. two\n> three *or four*\n```js\nx * 2 # y\n```\nsnake_case")).toBe("T one two three or four x * 2 # y snake_case");
});

test("everything is inside the picture, also left of and above the start", () => {
  const svg = mapOf(board([box("a", { x: -500, y: -300 }), box("b", { x: 100, y: 50 })], { frames: [{ id: "f", title: "Area", x: -520, y: -320, w: 300, h: 150 }] }));
  expect(svg).toContain('viewBox="-544 -358 918 532"');
  expect(textsOf(svg)[0]).toEqual(["frame-title", "Area"]);
});

test("titles are larger on a large canvas", () => {
  const sizeIn = (x: number) => Number(/class="title"[^>]*font-size="(\d+)"/.exec(mapOf(board([box("a"), box("b", { x })])))![1]);
  expect([sizeIn(300), sizeIn(2500), sizeIn(90_000)]).toEqual([14, 28, 35]);
  // A low box has room for its title too.
  expect(mapOf(board([box("a", { h: 32, closed: true }), box("b", { x: 90_000 })]))).toContain('font-size="18">a<');
});

test("lines go between the sides that look at each other", () => {
  const svg = mapOf(board([box("a"), box("b", { x: 400 }), box("c", { y: 300 })], { lines: [{ from: "a", to: "b", kind: "branch" }, { from: "b", to: "a", kind: "given" }, { from: "a", to: "c", kind: "made" }] }));
  expect([...svg.matchAll(/class="(edge[^"]*)".* d="([^"]+)"/g)].map(([, kind, path]) => [kind, path])).toEqual([["edge", "M250 50C325 50 325 50 400 50"], ["edge given", "M400 50C325 50 325 50 250 50"], ["edge", "M125 100C125 200 125 200 125 300"]]);
});

const COLOURED: Board = { project: "P", name: "Main", lines: [], boxes: [{ id: "a", kind: "note", title: "a", x: 0, y: 0, w: 250, h: 100, colour: "red" }], frames: [{ id: "f", title: "Area", x: -20, y: -20, w: 300, h: 200, colour: "blue" }] };
test("notes and frames have their colour, and the others none", () => {
  expect(mapOf(COLOURED)).toContain('height="4" rx="2" fill="#e0574a"');
  expect(mapOf(COLOURED)).toContain('style="fill:#3d86d6');
  expect(mapOf(board([box("a")]))).not.toContain('height="4"');
});

test("a drawn line has its label, which cannot be anything but words", () => {
  const svg = mapOf(board([box("a"), box("b", { x: 400 })], { relations: [{ from: "a", to: "b", label: "<b>backs</b>" }, { from: "a", to: "gone" }] }));
  expect(svg).toContain("&lt;b&gt;backs&lt;/b&gt;</text>");
  expect(svg.match(/class="edge"/g)).toHaveLength(1);
});
