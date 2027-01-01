import { expect, test } from "bun:test";
import { shapeOf } from "../src/plugin-state.ts";

test("a plugin's box takes the shape of its content, within limits", () => {
  expect([shapeOf(300, 150), shapeOf(900, 100), shapeOf(10, 9000)]).toEqual([2, 5, 0.5]);
  expect([shapeOf(0, 5), shapeOf(-1, -1), shapeOf("3", 1), shapeOf(NaN, 1), shapeOf(Infinity, 1), shapeOf(undefined, undefined)]).toEqual(Array(6).fill(undefined));
});
