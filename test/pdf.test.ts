import { expect, test } from "bun:test";
import { drawnAt, joined, type Piece, placeOf, wordsIn } from "../src/page/pdf.ts";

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
