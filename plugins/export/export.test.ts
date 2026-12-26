import { expect, test } from "bun:test";
import type { Board, BoardBox, Text } from "../../src/plugin-api.ts";
import manifest from "./plugin.json";
import run, { FORMATS } from "./src/export.ts";
import { archiveOf, lower, markdownOf } from "./src/markdown.ts";
import { outlineOf } from "./src/outline.ts";
import { pageOf } from "./src/page.ts";
import { pictureOf } from "./src/picture.ts";

const box = (id: string, more: Partial<BoardBox> = {}): BoardBox => ({ id, kind: "note", title: id, x: 0, y: 0, w: 250, h: 100, ...more });
const board = (boxes: BoardBox[], more: Partial<Board> = {}): Board => ({ project: "P", name: "Main", boxes, frames: [], lines: [], ...more });
const flat = (text: Text) => (typeof text === "string" ? text : text.map((part) => (typeof part === "string" ? part : `{${part.box}}`)).join(""));

test("each format of plugin.json makes its files, and one box by itself gives them its name", async () => {
  const { formats } = manifest.attaches[0]!;
  expect(formats.map(({ id }) => id)).toEqual(Object.keys(FORMATS));
  for (const { id, end, zip } of formats) {
    const { files } = await run({ format: id, board: board([box("a", { title: "Plan" })]) });
    expect(files.map(({ name }) => name)).toEqual(zip ? ["Main.md", "Plan.md"] : [`Main${end}`]);
    if (!zip) expect((await run({ format: id, board: board([box("a", { title: "Plan" })], { part: true }) })).files[0]!.name).toBe(`Plan${end}`);
  }
});

test("one reads row by row, and then frame by frame", () => {
  const parts = outlineOf(board([box("c", { y: 300 }), box("b", { x: 300, y: 10 }), box("a", { y: 30 }), box("in", { frame: "f" })], { frames: [{ id: "f", title: "Area", x: 0, y: 0, w: 9, h: 9 }, { id: "empty", title: "E", x: 0, y: 0, w: 9, h: 9 }] }));
  expect(parts.map(({ title, boxes }) => [title, boxes.map(({ id }) => id)])).toEqual([[undefined, ["a", "b", "c"]], ["Area", ["in"]]]);
});

test("Markdown has all words once, with headings in their order", () => {
  const text = markdownOf(board([
    box("talk", { kind: "conversation", title: "Why", text: "## User: Why?\n\n### Agent\nBecause." }), box("note", { title: "Plan *b*", text: "# Plan *b*\nDo it\n## Later\n```\n# no heading\n```", y: 200 }),
    box("web", { kind: "link", title: "Page", address: "https://a.example/x", text: "found", y: 400 }), box("csv", { kind: "file", title: "d.csv", path: "files/d.csv", text: "a,b\n```", y: 600 }),
  ], { lines: [{ from: "note", to: "talk", kind: "given" }] }));
  expect(text).toBe("# Main\n\n## Why\n\n#### User: Why?\n\n##### Agent\nBecause.\n\n## Plan \\*b\\*\n\nDo it\n#### Later\n```\n# no heading\n```\n\n- Given to: Why\n\n## Page\n\n<https://a.example/x>\n\n## d.csv\n\nFile: files/d.csv\n\n````\na,b\n```\n````\n");
  expect(lower("~~~\n# a\n```\n# b\n~~~\n# c", 1)).toBe("~~~\n# a\n```\n# b\n~~~\n## c");
});

test("an archive keeps each file where it is in the folder, with a page that leads to all", () => {
  const { files } = archiveOf(board([
    box("a", { title: "Main", text: "one", path: "Main.md" }), box("b", { title: "Main", text: "two" }), box("up", { title: "Up: high", text: "three", path: "../out/Up.md" }), box("pic", { kind: "image", title: "x (1).png", mime: "image/png", path: "files/x (1).png" }),
    box("dot", { kind: "file", title: "c.bin", path: ".wanderful/files/c.bin" }), box("talk", { kind: "conversation", title: "Why/how?", text: "four" }), box("web", { kind: "link", title: "W", address: "https://a.example/", path: "files/w.html" }), box("ref", { kind: "ref", title: "R" }),
  ]));
  expect(files.slice(1)).toEqual([
    { name: "Main.md", text: "one" }, { name: "Main 2.md", text: "two" }, { name: "Up.md", text: "three" }, { name: "files/x (1).png", box: "pic" }, { name: "files/c.bin", box: "dot" }, { name: "conversations/Why how.md", text: "four" }, { name: "files/w.html", box: "web" },
  ]);
  expect(files[0]).toMatchObject({ name: "Main 3.md", text: expect.stringContaining("![files/x (1).png](<files/x (1).png>)") });
});

const evil = `</pre></text></svg><script>alert(1)</script><img src=x onerror=alert(2)>[a](javascript:alert(3)) ![b](https://track.example/p.png) "'`;
const all = board([box("a", { title: evil, text: evil }), box("b", { kind: "conversation", title: evil, text: evil, y: 200 }), box("c", { kind: "file", title: evil, path: evil, text: evil, y: 400 }), box("d", { kind: "link", title: evil, address: `javascript:alert("4")`, text: evil, y: 600 }), box("e", { kind: "image", mime: "image/png", title: evil, y: 800 })], { name: evil, project: evil, frames: [{ id: "f", title: evil, x: 0, y: 0, w: 300, h: 300 }], lines: [{ from: "a", to: "b", kind: "given" }] });

test("words from anywhere stay words on a page and in a picture", async () => {
  for (const [text, tags] of [[flat(pageOf(all, evil)), /^(html|head|meta|title|style|body|header|h[1-6]|p|svg|defs|marker|path|rect|text|a|section|article|img|pre|ul|li|br|code|strong|em)$/], [flat(pictureOf(all)), /^(svg|title|style|defs|marker|path|rect|text|image)$/]] as const) {
    const seen: string[] = [];
    await new HTMLRewriter().on("*", { element(one) {
      seen.push(one.tagName);
      for (const [name, value] of one.attributes) if (/^on/i.test(name) || /^\s*javascript:/i.test(value) || (/^(src|href)$/.test(name) && !/^(#|\{|https?:|url)/.test(value))) throw new Error(`${one.tagName} ${name}=${value}`);
    } }).transform(new Response(text)).text();
    expect(seen.filter((tag) => !tags.test(tag))).toEqual([]);
    expect(seen.filter((tag) => tag === "img" || tag === "image")).toHaveLength(1);
  }
});

test("a page has a way from each box to those it leads to, and its own rules against loading", () => {
  const text = flat(pageOf(board([box("a", { title: "Plan", text: "# Plan\nSee **this** [site](https://a.example/)\n\n- [x] done" }), box("b", { title: "Pic", kind: "image", mime: "image/png", y: 200 })], { lines: [{ from: "a", to: "b", kind: "given" }] }), "Main"));
  for (const part of [`content="default-src 'none'; img-src data:;`, `<article id="box-1"><h2>Plan</h2>`, `<strong>this</strong> <a href="https://a.example/" rel="noreferrer">site</a>`, "☑ done", `<li>Given to: <a href="#box-2">Pic</a></li>`, `<img alt="Pic" src="{b}">`, `<a href="#box-1"><svg`]) expect(text).toContain(part);
  // One box needs no map, but the colours that come with it.
  expect(flat(pageOf(board([box("a")]), "a"))).toMatch(/^(?![^]*<svg)[^]*--paper:/);
});

test("a picture has every word, also of closed boxes, and room for what is in it", () => {
  const words = Array.from({ length: 300 }, (_, at) => `word${at}`);
  const text = flat(pictureOf(board([box("a", { title: "Plan", text: `# Plan\n## Part\n${words.join(" ")}`, closed: true, h: 32 }), box("b", { y: 60, kind: "image", mime: "image/png", h: 220 })])));
  for (const word of words) expect(text).toMatch(new RegExp(`\\b${word}\\b`));
  expect(text).toMatch(/class="title"[^>]*>Part</);
  const more = flat(pictureOf(board([box("t", { text: "| A | B |\n|---|:-:|\n| 1 | 2 |" }), box("l", { kind: "link", address: "https://a.example/", x: 300 })])));
  for (const part of [">| A | B |<", ">| 1 | 2 |<", ">https://a.example/<"]) expect(more).toContain(part);
  expect(more).not.toContain("---");
  const [first, second] = [...text.matchAll(/<svg x="0" y="(\d+)" width="250" height="(\d+)"/g)].map(([, y, h]) => [Number(y), Number(h)] as const);
  expect(second![0]).toBe(first![0] + first![1] + 28);
  expect(text).toMatch(/<image [^>]*href="\{b\}"\/>/);
});
