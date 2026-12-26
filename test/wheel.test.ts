import { expect, test } from "bun:test";
import { goesOn } from "../src/page/wheel.ts";

const at = (timeStamp: number, clientX = 0, clientY = 0) => ({ timeStamp, clientX, clientY });

test("a scroll goes on until it rests or the pointer is moved", () => {
  expect(goesOn(1000, at(0), at(1016))).toBe(true);
  // However long it lasts, as long as it does not rest.
  expect(goesOn(60_000, at(0), at(60_100, 3, 3))).toBe(true);
  expect(goesOn(1000, at(0), at(1300))).toBe(false);
  expect(goesOn(1000, at(0), at(1016, 40, 0))).toBe(false);
});
