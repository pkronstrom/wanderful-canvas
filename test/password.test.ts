import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { keyOf, start } from "../src/app.ts";
import { Door, setPassword } from "../src/password.ts";
import { appDir } from "../src/store/paths.ts";
import { folders } from "./helpers.ts";

const GOOD = "ferns like the shade";
let base: string;
beforeEach(() => void ({ base } = folders()));
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
  for (const name of ["WANDERFUL_HOME", "WANDERFUL_PORT", "WANDERFUL_ALSO"]) delete process.env[name];
});

test("a password is kept as a hash that only the user can read, and a new one signs everybody out", async () => {
  const key = keyOf(base);
  await setPassword(base, GOOD);
  expect(readFileSync(join(base, "password"), "utf8")).toStartWith("$argon2id$");
  expect(statSync(join(base, "password")).mode & 0o777).toBe(0o600);
  expect(keyOf(base)).not.toBe(key);
  await expect(setPassword(base, "short")).rejects.toThrow("12 to 200");
});

test("the right password gives the key, and guessing gets slower for everyone", async () => {
  let now = 1000;
  const door = new Door(base, "the-key", () => now);
  await expect(door.enter(GOOD)).rejects.toThrow("No password");
  await setPassword(base, GOOD);
  expect(await door.enter(GOOD)).toBe("the-key");
  for (const wrong of ["", undefined, { a: 1 }, "x".repeat(5000), `${GOOD}!`]) await expect(door.enter(wrong)).rejects.toThrow("not the password");
  await expect(door.enter(GOOD)).rejects.toThrow("Try again in 5 seconds");
  now += 5000;
  await expect(door.enter("wrong")).rejects.toThrow("not the password");
  now += 9000;
  await expect(door.enter(GOOD)).rejects.toThrow("Try again in 1 seconds");
  now += 1000;
  expect(await door.enter(GOOD)).toBe("the-key");
  // The count starts again.
  await expect(door.enter("wrong")).rejects.toThrow("not the password");
  expect(await door.enter(GOOD)).toBe("the-key");
});

test("only one password is checked at a time", async () => {
  await setPassword(base, GOOD);
  const door = new Door(base, "the-key");
  const both = await Promise.allSettled([door.enter(GOOD), door.enter(GOOD)]);
  expect(both.map((one) => one.status)).toEqual(["fulfilled", "rejected"]);
});

test("a page without the key can only ask for a password, from the right address", async () => {
  process.env.WANDERFUL_PORT = "0";
  process.env.WANDERFUL_ALSO = "canvas.example";
  const app = await start({ html: "<p>page", js: "", pdf: "", css: "" });
  try {
    const { origin } = new URL(app.address());
    const ask = (body?: unknown, headers: Record<string, string> = {}, path = "enter") =>
      fetch(`${origin}/api/${path}`, { method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined, headers: { host: "canvas.example", ...headers } });
    expect(await (await ask()).json()).toEqual({ password: false });
    expect((await ask({ password: GOOD })).status).toBe(400);
    await setPassword(appDir(), GOOD);
    expect(await (await ask()).json()).toEqual({ password: true });
    expect((await ask({ password: "wrong" })).status).toBe(400);
    expect((await ask({ password: GOOD }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await ask({ password: GOOD }, { host: "evil.example" })).status).toBe(403);
    expect((await ask({ password: "x".repeat(3000) })).status).toBe(413);
    expect((await ask(undefined, {}, "projects")).status).toBe(401);
    const { key } = (await (await ask({ password: GOOD }, { origin: "https://canvas.example" })).json()) as { key: string };
    expect((await ask(undefined, { authorization: `Bearer ${key}` }, "projects")).status).toBe(200);
  } finally {
    await app.close();
  }
});
