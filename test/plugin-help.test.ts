import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { allowsOf, helpFor } from "../src/plugin-state.ts";
import { Plugins } from "../src/plugins.ts";
import { folders, openProject } from "./helpers.ts";

const own = Plugins.shelf;
let base: string, shelf: string, plugins: Plugins;
beforeEach(() => {
  ({ base } = folders());
  shelf = Plugins.shelf = join(base, "shelf");
  mkdirSync(shelf);
  plugins = new Plugins();
});
afterEach(() => {
  Plugins.shelf = own;
  rmSync(base, { recursive: true, force: true });
});
const put = (id: string, attaches: object[], wants: object = {}) => {
  mkdirSync(join(shelf, id), { recursive: true });
  writeFileSync(join(shelf, id, "plugin.json"), JSON.stringify({ api: 2, id, name: `The ${id}`, version: "1", description: "Does", attaches, wants }));
  writeFileSync(join(shelf, id, "run.js"), "export default () => undefined;");
};
const reader = (...ends: string[]) => ({ to: "file.read", run: "run.js", for: ends });
const viewer = (...ends: string[]) => ({ to: "file.view", run: "run.js", for: ends });
const linker = (...sites: string[]) => ({ to: "link.read", run: "run.js", for: sites });
const site = (name: string) => ({ [name]: { web: `https://${name}.example/{id}`, why: "Ask", learns: "which link" } });
const file = (title: string) => ({ kind: "file" as const, title, text: "", removed: false });
const link = (text: string) => ({ kind: "link" as const, title: text, text, removed: false });
const found = (item: Parameters<typeof helpFor>[0]) => { const one = helpFor(item, plugins.list(), plugins.help()); return one && [one.plugin.id, one.kind, one.reads, one.plugin.installed]; };

test("a box that nothing takes finds the plugin for its kind, from the shelf or switched off", () => {
  put("books", [reader(".book", ".old.book")]);
  put("looks", [viewer(".book", ".pic3")]);
  put("sites", [linker("site.example")], site("site"));
  expect(found(file("A.BOOK"))).toEqual(["books", ".book", true, false]);
  expect(found(file("A.pic3"))).toEqual(["looks", ".pic3", false, false]);
  expect(found(link("https://www.site.example/a"))).toEqual(["sites", "site.example", true, false]);
  for (const other of [file("A.other"), link("https://notsite.example/"), link("no address"), { ...file("A.book"), removed: true }, { ...file("A.book"), problem: "missing" as const }, { ...file("A.book"), kind: "note" as const }]) expect(found(other)).toBeUndefined();

  plugins.install("books");
  expect(found(file("A.book"))).toBeUndefined();
  plugins.choose("books", { enabled: false });
  expect(found(file("A.book"))).toEqual(["books", ".book", true, true]);
  // One that only shows it is enough: the user has chosen.
  plugins.install("looks");
  expect(found(file("A.book"))).toBeUndefined();
});

test("a plugin for links to any site is offered only for those that it names", () => {
  put("cards", [linker("site.example", "*")], { page: { web: "{address}", gives: "page-data", why: "Read what a page says about itself", learns: "that you read it" } });
  expect(found(link("https://site.example/a"))).toEqual(["cards", "site.example", true, false]);
  expect(found(link("https://other.example/a"))).toBeUndefined();
  expect(allowsOf(plugins.help().offers[0]!)).toBe("It may also: Read what a page says about itself.");
});

test("what a yes allows is said, and a no to a kind is kept for all canvases", () => {
  put("books", [reader(".book", ".tome")]);
  put("sites", [linker("site.example")], site("site"));
  const [books, sites] = plugins.help().offers;
  expect([allowsOf(books!), allowsOf(sites!)]).toEqual(["It connects to nothing.", "Connects to site.example."]);
  expect(plugins.notFor(".book").never).toEqual([".book"]);
  plugins = new Plugins();
  expect([found(file("A.book")), found(file("A.tome"))?.[1]]).toEqual([undefined, ".tome"]);
});

test("a broken package on the shelf is only left out", () => {
  put("books", [reader(".book")]);
  mkdirSync(join(shelf, "broken"));
  writeFileSync(join(shelf, "broken", "plugin.json"), "{");
  expect(plugins.help().offers.map(({ id }) => id)).toEqual(["books"]);
});

test("an agent hears which plugin could read a box, and only then", async () => {
  put("books", [reader(".book")]);
  put("looks", [viewer(".pic3")]);
  const p = await openProject(base, undefined, undefined, "expanded");
  try {
    const add = async (name: string) => {
      const id = crypto.randomUUID();
      await p.project.addItem({ id, kind: "file", name, file: { ...p.project.addFile(new Uint8Array([1, 0, 2])), mime: "" } });
      return id;
    };
    const [book, other, picture] = [await add("War.book"), await add("War.other"), await add("War.pic3")];
    await p.project.ask(p.id, crypto.randomUUID(), "What is it?", [book, other, picture]);
    await p.ended();
    const said = p.fake.sent.at(-1)!;
    expect(said.match(/The plugin [^.]+ could read it and is not on\. Only the user can turn it on/g)).toEqual(["The plugin The books could read it and is not on. Only the user can turn it on"]);
    await p.do(["canvas_open", { id: book }]);
    await p.ended();
    expect(JSON.stringify(p.last())).toContain("The plugin The books could read it");
  } finally {
    await p.project.close();
  }
});
