import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Plugins } from "../src/plugins.ts";
import { folders } from "./helpers.ts";

const own = Plugins.shelf;
let base: string, shelf: string, home: string, plugins: Plugins;
beforeEach(() => {
  ({ base } = folders());
  home = process.env.WANDERFUL_HOME!;
  shelf = Plugins.shelf = join(base, "shelf");
  mkdirSync(shelf);
  plugins = new Plugins();
});
afterEach(() => {
  Plugins.shelf = own;
  rmSync(base, { recursive: true, force: true });
});
const find = { why: "Find things", learns: "the words", web: "https://find.example/{q}" };
const put = (id: string, more: object = {}, script = "1") => {
  mkdirSync(join(shelf, id, "dist"), { recursive: true });
  writeFileSync(join(shelf, id, "plugin.json"), JSON.stringify({ api: 2, id, name: id, version: "1", description: "Shows", attaches: [{ to: "file.view", run: "dist/view.js", for: [`.${id}`] }], wants: { find }, ...more }));
  writeFileSync(join(shelf, id, "dist/view.js"), script);
};

test("what is in the folder can be installed, and is not offered again before it is different", () => {
  put("demo");
  writeFileSync(join(shelf, "demo/README.md"), "# Demo");
  expect(plugins.shelf()).toMatchObject({ folder: shelf, broken: [], offers: [{ id: "demo", installed: false, readme: "# Demo", does: ["Opens every box whose name ends in .demo"], details: [{ name: "Hook file.view" }, { name: "Tools for agents" }, { code: expect.stringContaining("find.example") }], asks: ["Find things. find.example learns the words"], news: [] }] });
  expect(plugins.install("demo")).toMatchObject({ enabled: false, readme: "# Demo" });
  expect(plugins.shelf().offers).toEqual([]);
  put("demo", { version: "2" }, "2");
  expect(plugins.shelf().offers).toMatchObject([{ installed: true, before: "1", version: "2", news: [] }]);
  for (const id of ["..", "../shelf/demo", "nope", ""]) expect(() => plugins.install(id)).toThrow("not in the folder");
});

test("an update says what is new, and only what stayed the same stays allowed", () => {
  put("demo", { wants: { find, draw: { ...find, why: "Draw" }, old: { ...find, why: "Old things" } } });
  plugins.install("demo");
  plugins.choose("demo", { enabled: true });
  for (const name of ["find", "draw", "old"]) plugins.choose("demo", { want: { name, on: true } });
  put("demo", { version: "2", wants: { find, draw: { ...find, why: "Draw", learns: "everything" }, more: { ...find, why: "More" } } });
  expect(plugins.shelf().offers[0]!.news).toEqual(["Changed: Draw. find.example learns everything. Off until you allow it again.", "New: More. find.example learns the words. Off until you allow it.", "No longer asks for: Old things."]);
  expect(plugins.install("demo")).toMatchObject({ enabled: true, wants: [{ name: "find", on: true }, { name: "draw", on: false }, { name: "more", on: false }] });
  put("demo", { version: "3", attaches: [{ to: "file.view", run: "dist/view.js", for: [".demo", ".other"] }] });
  expect(plugins.shelf().offers[0]!.news.slice(0, 2)).toEqual(["New: Opens every box whose name ends in .demo, .other.", "It is switched off until you switch it on again."]);
  expect(plugins.install("demo").enabled).toBe(false);
});

test("to change files that were only read is something new to agree to, and so are larger files", () => {
  const view = (readOnly?: string[]) => ({ attaches: [{ to: "file.view", run: "dist/view.js", for: [".demo", ".log"], readOnly }] });
  put("demo", view());
  plugins.install("demo");
  const on = () => plugins.choose("demo", { enabled: true, want: { name: "find", on: true } });
  const update = (version: string, more: object) => { put("demo", { ...more, version }); return { news: plugins.shelf().offers[0]!.news, now: plugins.install("demo") }; };
  on();
  const larger = update("2", view([".log"]));
  expect(larger).toMatchObject({ news: ["New: Only reads .log, and never changes these files. Gets them up to 20 MB.", "It is switched off until you switch it on again."], now: { enabled: false, readOnly: [".log"], wants: [{ on: true }] } });
  on();
  expect(update("3", view([".log"]))).toMatchObject({ news: [], now: { enabled: true } });
  expect(update("4", view())).toMatchObject({ news: ["New: Can change files that end in .log. Until now it only read them.", "It is switched off until you switch it on again."], now: { enabled: false, readOnly: [] } });
});

test("an update names a new type of link, and a plugin that gets its first types keeps what was allowed", () => {
  const link = (types?: object[]) => ({ attaches: [{ to: "link.read", run: "dist/view.js", for: ["site.example"], ...(types && { types }) }] });
  const one = { id: "one", name: "One", shows: "The first", uses: ["find"] };
  put("demo", link());
  plugins.install("demo");
  plugins.choose("demo", { enabled: true, want: { name: "find", on: true } });
  put("demo", { ...link([one]), version: "2" });
  expect(plugins.shelf().offers[0]!.news).toEqual([]);
  expect(plugins.install("demo")).toMatchObject({ enabled: true, types: [{ id: "one", on: true }], wants: [{ on: true }] });
  put("demo", { ...link([one, { ...one, id: "two", name: "Two", shows: "The second" }]), version: "3" });
  expect(plugins.shelf().offers[0]!.news).toEqual(["New type of link: Two. The second."]);
});

test("a plugin from another folder gets nothing that another with its name was allowed", () => {
  put("demo");
  plugins.install("demo");
  plugins.choose("demo", { enabled: true, want: { name: "find", on: true, address: "https://mine.example/{q}", key: "secret" } });
  const elsewhere = join(base, "elsewhere");
  cpSync(join(shelf, "demo"), elsewhere, { recursive: true });
  expect(plugins.add(elsewhere)).toMatchObject({ enabled: false, wants: [{ on: false, address: "https://find.example/{q}", hasKey: false }] });
  // Its own newer version is the same plugin.
  plugins.choose("demo", { enabled: true, want: { name: "find", on: true } });
  expect(plugins.add(elsewhere)).toMatchObject({ enabled: true, wants: [{ on: true }] });
});

test("names that JavaScript uses itself are no plugins and nothing to allow", () => {
  put("constructor");
  expect(plugins.shelf()).toMatchObject({ offers: [], broken: [{ id: "constructor" }] });
  put("demo", { wants: { constructor: find } });
  expect(() => plugins.install("demo")).toThrow("proper name");
});

test("a broken package is shown with the reason, and an installed one can be removed", () => {
  put("future", { attaches: [{ to: "look", run: "dist/view.js" }] });
  put("unbuilt");
  rmSync(join(shelf, "unbuilt/dist"), { recursive: true });
  put("other", { id: "demo" });
  mkdirSync(join(shelf, "empty"));
  symlinkSync("/etc", join(shelf, "etc"));
  mkdirSync(join(home, "plugins/rotten"), { recursive: true });
  writeFileSync(join(home, "plugins/rotten/plugin.json"), "{");
  const { offers, broken } = plugins.shelf();
  expect(offers).toEqual([]);
  expect(broken).toEqual([
    { id: "rotten", why: "plugin.json could not be read.", installed: true }, { id: "empty", why: "There is no plugin.json in this folder.", installed: false }, { id: "future", why: "Needs a newer Wanderful.", installed: false },
    { id: "other", why: "Its folder has another name than its id.", installed: false }, { id: "unbuilt", why: "dist/view.js is not there. The plugin may have to be built first.", installed: false },
  ]);
  expect(() => plugins.install("future")).toThrow("newer Wanderful");
  expect(plugins.list()).toEqual([]);
  plugins.remove("rotten");
  expect(existsSync(join(home, "plugins/rotten"))).toBe(false);
  Plugins.shelf = join(base, "not-there");
  expect(plugins.shelf()).toMatchObject({ offers: [], broken: [] });
});

test("the map of before works on, is offered as an update, and keeps what was allowed", () => {
  // As the first version of Wanderful installed it, with a service that the user gave.
  const old = join(home, "plugins/geo-map");
  mkdirSync(old, { recursive: true });
  const now = JSON.parse(readFileSync(join(own, "geo-map/plugin.json"), "utf8"));
  const wants = Object.fromEntries(Object.entries(now.wants as Record<string, { web: unknown }>).map(([name, { web, ...more }]) => [name, { ...more, ...(web === true ? {} : { address: web }) }]));
  writeFileSync(join(old, "plugin.json"), JSON.stringify({ api: 1, id: "geo-map", name: "Map", version: "0.1.0", description: now.description, opens: now.attaches[0].for, create: now.attaches[0].new, wants }));
  writeFileSync(join(old, "main.js"), "the old map");
  writeFileSync(join(old, "main.css"), "old{}");
  const route = "http://127.0.0.1:5000/{mode}/{from};{to}";
  writeFileSync(join(home, "plugins.json"), JSON.stringify({ "geo-map": { enabled: true, wants: { places: { on: true }, tiles: { on: false }, route: { on: true, address: route, key: "hush" } } } }));
  const allowed = () => plugins.list().map(({ enabled, opens, wants }) => ({ enabled, opens, wants: wants.map(({ name, on, address, hasKey }) => [name, on, address, hasKey]) }));
  const before = allowed();
  expect(before).toMatchObject([{ enabled: true, opens: now.attaches[0].for }]);
  expect(before[0]!.wants[2]).toEqual(["route", true, route, true]);
  expect(plugins.page("geo-map")).toContain("old{}</style><body><script>the old map");

  cpSync(join(own, "geo-map"), join(shelf, "geo-map"), { recursive: true, filter: (path) => !path.includes("node_modules") });
  expect(plugins.shelf()).toMatchObject({ broken: [], offers: [{ id: "geo-map", installed: true, before: "0.1.0", news: [expect.stringContaining("Only reads .gpx"), expect.stringContaining("switched off"), expect.stringContaining("New: Tells agents")] }] });
  plugins.install("geo-map");
  // It gets larger files now, so the user switches it on again. The rest that was allowed is still allowed.
  expect(allowed()).toEqual([{ ...before[0]!, enabled: false }]);
  plugins.choose("geo-map", { enabled: true });
  expect(plugins.page("geo-map")).not.toContain("the old map");
  expect(existsSync(join(old, "main.js"))).toBe(false);
});
