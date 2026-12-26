import { expect, test } from "bun:test";
import { drawnAt } from "../src/page/pdf.ts";
import { joined, nearest, type Piece, placeOf, rectsOf, wordsIn } from "../src/pdf-words.ts";

const piece = (str: string, transform: number[], hasEOL = false): Piece => ({ str, transform, width: 50, fontName: "f", hasEOL });
/** A page of 600 by 800: PDFs count from the lower left corner. */
const UPRIGHT = [1, 0, 0, -1, 0, 800];

test("words of a PDF lie where they are drawn, also on a page that is turned", () => {
  const word = piece("Hello", [12, 0, 0, 12, 100, 700]);
  const { left, top, size, turn } = placeOf(word, UPRIGHT, { ascent: 0.75 });
  expect([left, top, size, turn]).toEqual([100, 91, 12, 0]);
  const turned = placeOf(word, [0, 1, 1, 0, 0, 0], { ascent: 0.75 });
  expect([turned.left, turned.top, turned.size].map(Math.round)).toEqual([709, 100, 12]);
  expect(turned.turn).toBeCloseTo(Math.PI / 2);
});

test("words are found in any letters and over the end of a line, at their place in the page", () => {
  const { text, starts } = joined([piece("The Magic", UPRIGHT, true), piece("word (is", UPRIGHT), piece(" here).", UPRIGHT)]);
  expect([text, starts]).toEqual(["The Magic\nword (is here).", [0, 10, 18]]);
  expect(wordsIn(text, " magic  word ")).toEqual([{ from: 4, to: 14 }]);
  expect(wordsIn(text, "(is here)")).toEqual([{ from: 15, to: 24 }]);
  expect([wordsIn(text, "  "), wordsIn(text, "nothing")]).toEqual([[], []]);
});

test("a page is drawn as finely as the screen shows it, but never with more dots than a phone can hold", () => {
  expect(drawnAt(600, 800, 1.5, 2)).toBe(3);
  const most = drawnAt(600, 800, 6, 3);
  expect(600 * most * 800 * most).toBeLessThanOrEqual(12_000_001);
});

test("marked words get one box for a line, also when it is made of several pieces", () => {
  const line = (str: string, x: number, y: number, hasEOL = false) => piece(str, [10, 0, 0, 10, x, y], hasEOL);
  const pieces = [line("ferns and ", 100, 700), line("hosta", 150, 700, true), line("in shade", 100, 680)];
  const page = { pieces, styles: { f: { ascent: 0.8 } }, ...joined(pieces) };
  // "and hosta in"
  const boxes = rectsOf(page, UPRIGHT, 6, 18);
  expect(boxes.map((one) => one.map(Math.round))).toEqual([[130, 92, 70, 10], [100, 112, 13, 10]]);
  expect(rectsOf(page, UPRIGHT, 3, 3)).toEqual([]);
  const turned = rectsOf(page, [0, 1, 1, 0, 0, 0], 10, 15);
  expect(turned.map((one) => one.map(Math.round))).toEqual([[698, 150, 10, 50]]);
});

test("words that moved are looked for near where they were", () => {
  expect(nearest([{ from: 5, to: 9 }, { from: 70, to: 74 }], 60)).toEqual({ from: 70, to: 74 });
  expect(nearest([], 60)).toBeUndefined();
});
