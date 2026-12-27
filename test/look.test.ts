import { afterEach, expect, test } from "bun:test";
import { readLook, THEMES } from "../src/page/look.ts";

const kept = (look?: object) => { (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => (look ? JSON.stringify(look) : null) }; return readLook(); };
afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });

test("light or dark follows the device until it is chosen, and the old dark theme stays dark", () => {
  expect(kept().shade).toBeUndefined();
  expect(kept({ theme: "hidden", shade: "light" })).toMatchObject({ theme: "hidden", shade: "light" });
  expect(kept({ theme: "technical-dark", text: 1.3 })).toMatchObject({ theme: "technical", shade: "dark", text: 1.3 });
});

test("Minimal is the default and Quiet keeps the saved Hidden preference", () => {
  expect(kept().theme).toBe("minimal");
  expect(THEMES[kept({ theme: "hidden" }).theme]).toBe("Quiet");
  expect(kept({ theme: "folio", shade: "dark" })).toMatchObject({ theme: "folio", shade: "dark" });
});

test("boxes have a title bar until another style is chosen, also for a look that was saved before there were styles", () => {
  expect(kept().boxes).toBe("header");
  expect(kept({ theme: "folio" }).boxes).toBe("header");
  expect(kept({ theme: "hidden", boxes: "card" })).toMatchObject({ theme: "hidden", boxes: "card" });
});
