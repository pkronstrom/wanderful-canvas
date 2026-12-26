import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join as at } from "node:path";
import { Changed } from "../src/errors.ts";
import { hits, isOurs, join, readSvg, type Stroke, toSvg } from "../src/page/strokes.ts";
import { folders, openProject } from "./helpers.ts";

const line = (id: string, x = 10): Stroke => ({ id, colour: "#d3302f", size: 5, points: [[x, 10, 0.5], [x + 50, 40, 0.7], [x + 90, 90, 0.4]], even: true });
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));

let base: string, box: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  let root: string;
  ({ base, root } = folders());
  box = at(root, ".wanderful");
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const bytes = (strokes: Stroke[]) => new TextEncoder().encode(toSvg(strokes));
const add = (strokes: Stroke[]) => p.project.addFile(bytes(strokes)).hash;
const item = () => p.map().items[0]!;

test("a sketch is read back as it was drawn, and nothing else is taken from a file", () => {
  const strokes = [line("a"), line("b", 200)];
  expect(readSvg(toSvg(strokes))).toEqual(strokes);
  expect(readSvg('<svg><path fill="url(#x)" data-stroke="a 5 0 1,1,1"/><path fill="#fff" data-stroke="a 5 0 1,x,1"/><path fill="#fff" d="M0 0"/></svg>')).toEqual([]);
});

test("a sketch that holds something of another program is not drawn on, so nothing of it is lost", () => {
  const mine = toSvg([line("a"), { ...line("b"), shape: "rect", points: [[1, 1, 0.5], [9, 9, 0.5]] }]);
  expect([isOurs(toSvg([])), isOurs(mine), isOurs(mine.replaceAll("\n", "\r\n"))]).toEqual([true, true, true]);
  for (const other of ['<text x="1" y="1">Door</text>', '<path fill="#fff" d="M0 0"/>', '<path fill="red" d="M0 0" data-stroke="c 5 0 1,1,1"/>', "<!-- mine -->"])
    expect(isOurs(mine.replace("</svg>", `${other}</svg>`))).toBe(false);
  expect(isOurs(mine.replace('data-stroke="a', 'transform="scale(2)" data-stroke="a'))).toBe(false);
});

test("what was drawn in two places at once is all kept, and what was erased stays away", () => {
  const [a, b, mine, theirs] = [line("a"), line("b"), line("mine"), line("theirs")];
  expect(join([a, b], [b, mine], [a, b, theirs]).map((one) => one.id)).toEqual(["b", "theirs", "mine"]);
  expect(join([a, b], [a, b], [b]).map((one) => one.id)).toEqual(["b"]);
});

test("the eraser takes a line between its points too", () => {
  expect([hits(line("a"), 35, 25, 4), hits(line("a"), 35, 80, 4)]).toEqual([true, false]);
});

test("drawing changes the file, and a drawing over somebody else's is refused", async () => {
  const small = p.project.addFile(PNG).hash;
  const first = add([]);
  await p.project.addItem({ id: "aaaaaaaa-sketch", kind: "image", text: "sketch", name: "Sketch 1.svg", file: { hash: first, mime: "image/svg+xml" }, small });
  expect(item()).toMatchObject({ kind: "image", text: "sketch", version: 1, gives: "all", small: { mime: "image/png" } });
  const second = add([line("a")]);
  await p.project.redraw("aaaaaaaa-sketch", second, small, first);
  expect([item().version, item().file!.hash]).toEqual([1, second]);
  const file = at(box, item().path!);
  expect(readSvg(readFileSync(file, "utf8"))).toEqual([line("a")]);

  await p.project.ask(p.id, "q1", "Look at this", ["aaaaaaaa-sketch"]);
  await p.ended();
  await p.project.redraw("aaaaaaaa-sketch", add([line("a"), line("b")]), small, second);
  expect(item().version).toBe(2);

  writeFileSync(file, toSvg([line("theirs")]));
  await expect(p.project.redraw("aaaaaaaa-sketch", add([line("mine")]), small, item().file!.hash)).rejects.toBeInstanceOf(Changed);
  expect(readSvg(readFileSync(file, "utf8")).map((one) => one.id)).toEqual(["theirs"]);
  expect(item()).toMatchObject({ kind: "image", text: "sketch", file: { mime: "image/svg+xml" } });
});
