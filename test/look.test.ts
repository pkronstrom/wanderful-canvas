import { afterEach, expect, test } from "bun:test";
import { GRIDS, readLook, THEMES } from "../src/page/look.ts";

const kept = (look?: object) => { (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => (look ? JSON.stringify(look) : null) }; return readLook(); };
afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });

test("light or dark follows the device until it is chosen, and the old dark theme stays dark", () => {
  expect(kept().shade).toBeUndefined();
  expect(kept({ theme: "hidden", shade: "light" })).toMatchObject({ theme: "hidden", shade: "light" });
  expect(kept({ theme: "technical-dark", text: 1.3 })).toMatchObject({ theme: "technical", shade: "dark", text: 1.3 });
});

test("Minimal is the default and Quiet keeps the saved Hidden preference", () => {
  expect(kept().theme).toBe("minimal");
  expect(THEMES[kept({ theme: "sprout" }).theme]).toBe("Sprout");
  expect(THEMES[kept({ theme: "hidden" }).theme]).toBe("Quiet");
  expect(kept({ theme: "folio", shade: "dark" })).toMatchObject({ theme: "folio", shade: "dark" });
});

test("boxes have a title bar until another style is chosen, also for a look that was saved before there were styles", () => {
  expect(kept().boxes).toBe("header");
  expect(kept({ theme: "folio" }).boxes).toBe("header");
  expect(kept({ theme: "hidden", boxes: "card" })).toMatchObject({ theme: "hidden", boxes: "card" });
});

test("the grid is as it was until a finer one is chosen", () => {
  expect(kept({ theme: "folio", snap: true }).grid).toBe("normal");
  expect(GRIDS[kept({ grid: "fine" }).grid]).toBe(12);
  expect(GRIDS.normal % GRIDS.fine).toBe(0);
});

test("normal text on light and dark surfaces meets 4.5:1, including coloured notes and frames", async () => {
  const css = await Bun.file(new URL("../src/page/app.css", import.meta.url)).text();
  const rgb = (hex: string) => (hex.length === 3 ? hex.replace(/./g, "$&$&") : hex).match(/../g)!.map((n) => parseInt(n, 16));
  const mix = (a: number[], b: number[], amount: number) => a.map((n, i) => Math.round(n * amount + b[i]! * (1 - amount)));
  const light = (colour: number[]) => colour.reduce((sum, channel, i) => {
    const n = channel / 255;
    return sum + [0.2126, 0.7152, 0.0722][i]! * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
  }, 0.05);
  const tints = [...css.matchAll(/--tc:#(\w+)/g)].map((m) => rgb(m[1]!));
  expect(tints).toHaveLength(6);
  for (const theme of Object.keys(THEMES)) {
    const palettes = [...css.matchAll(/\[data-preview=(\w+)\] \{([^}]+)\}/g)].filter((m) => m[1] === theme);
    expect(palettes).toHaveLength(2);
    const colours: Record<string, number[]> = {};
    for (const [i, palette] of palettes.entries()) {
      for (const [, name, value] of palette[2]!.matchAll(/--([\w-]+):#(\w+)/g)) colours[name!] = rgb(value!);
      const c = (name: string) => colours[name]!;
      const check = (name: string, a: number[], b: number[]) => {
        const ratio = light(a) / light(b);
        expect(Math.max(ratio, 1 / ratio), `${theme} ${i ? "dark" : "light"} ${name}`).toBeGreaterThanOrEqual(4.5);
      };
      const surface = (name: string, bg: number[]) => {
        for (const fg of ["ink", "mut", "link", "deep", "mag", "ph"]) check(`${fg} on ${name}`, c(fg), bg);
      };
      for (const bg of ["sea", "paper", "soft", "soft2", "tint", "chat"]) surface(bg, c(bg) ?? c("paper"));
      for (const hue of ["h1", "h2", "h3", "h4", "h5", "h6", "mag"]) {
        check("marked passage", c("ink"), mix(c(hue), c("paper"), 0.2));
      }
      if (theme === "sprout") {
        surface("link title", c("source"));
        surface("file title", c("file"));
        surface("note title", mix(c("marker"), c("paper"), 0.16));
      }
      check("selection", c("selected-ink") ?? c("ink"), c("sel"));
      check("toolbar", rgb("eef4f9"), c("barbg"));
      for (const bg of ["fill", "fill2"]) check(bg, rgb("fff"), c(bg));
      for (const tint of tints) {
        surface("note", mix(tint, c("paper"), 0.22));
        check("frame title", mix(tint, c("ink"), 0.25), c("sea"));
        check("empty column", c("mut"), mix(tint, c("sea"), 0.12));
      }
    }
  }
});
