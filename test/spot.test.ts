import { expect, test } from "bun:test";
import { sameSpot } from "../src/page/spot.ts";

const written = "# Trip\n\nThe **old** harbour, see [the map](https://example.com/harbour).\n\n- soil\n- stones\n\n## Day 1\n\nWalk to the harbour.\n\n## Day 2\n\nWalk to the harbour.\n";
const shown = "Trip\nThe old harbour, see the map.\n\nsoil\nstones\n\nDay 1\nWalk to the harbour.\nDay 2\nWalk to the harbour.\n";
const go = (from: string, to: string, words: string, nth = 0) => {
  let at = -1;
  for (let i = 0; i <= nth; i++) at = from.indexOf(words, at + 1);
  const found = sameSpot(from, at, to);
  return found === undefined ? undefined : to.slice(found, found + words.length);
};

test("a place in a note is the same as it is shown and as it is written", () => {
  for (const words of ["Trip", "stones", "Day 2", "harbour, see", "map"]) {
    expect(go(shown, written, words)).toBe(words);
    expect(go(written, shown, words)).toBe(words);
  }
});

test("of the same words in several places it is the right one", () => {
  const second = shown.lastIndexOf("the harbour.");
  expect(sameSpot(shown, second, written)).toBe(written.lastIndexOf("the harbour."));
  expect(sameSpot(written, written.lastIndexOf("the harbour."), shown)).toBe(second);
  const first = shown.indexOf("the harbour.");
  expect(sameSpot(shown, first, written)).toBe(written.indexOf("the harbour."));
});

test("words that are not there have no place", () => {
  expect(sameSpot("something else", 5, written)).toBeUndefined();
  expect(sameSpot("", 0, written)).toBeUndefined();
});
