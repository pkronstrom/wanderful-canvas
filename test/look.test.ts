import { afterEach, expect, test } from "bun:test";
import { readLook } from "../src/page/look.ts";

const kept = (look?: object) => { (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => (look ? JSON.stringify(look) : null) }; return readLook(); };
afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });

test("light or dark follows the device until it is chosen, and the old dark theme stays dark", () => {
  expect(kept().shade).toBeUndefined();
  expect(kept({ theme: "hidden", shade: "light" })).toMatchObject({ theme: "hidden", shade: "light" });
  expect(kept({ theme: "technical-dark", text: 1.3 })).toMatchObject({ theme: "technical", shade: "dark", text: 1.3 });
});
