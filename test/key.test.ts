import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keyOf } from "../src/app.ts";
import { folders } from "./helpers.ts";

let base: string;
beforeEach(() => void ({ base } = folders()));
afterEach(() => rmSync(base, { recursive: true, force: true }));
const DAY = 24 * 60 * 60_000;

test("the key outlives a restart, for a month, and only the user can read it", () => {
  const first = keyOf(base, 1000);
  expect(first).toMatch(/^[\w-]{43}$/);
  expect(statSync(join(base, "key.json")).mode & 0o777).toBe(0o600);
  expect(keyOf(base, 1000 + 29 * DAY)).toBe(first);
  const next = keyOf(base, 1000 + 30 * DAY);
  expect(next).not.toBe(first);
  // A clock that was set back does not make a key last longer.
  expect(keyOf(base, 1000)).not.toBe(next);
});

test("a key that is broken or too short is not used", () => {
  for (const text of ["", "{", "null", '{"secret":"","made":1000}', '{"secret":"abc","made":1000}']) {
    writeFileSync(join(base, "key.json"), text);
    expect(keyOf(base, 2000)).toMatch(/^[\w-]{43}$/);
  }
});

test("a key that another program may know is not used again", () => {
  const first = keyOf(base, 1000);
  const next = keyOf(base, 2000, true);
  expect(next).not.toBe(first);
  expect(keyOf(base, 3000)).toBe(next);
});
