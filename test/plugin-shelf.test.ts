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
  expect(plugins.shelf()).toMatchObject({ folder: shelf, broken: [], offers: [{ id: "demo", installed: false, readme: "# Demo", does: ["Opens every box whose name ends in .demo"], enabled: false, wants: [{ name: "find", on: true }] }] });
  // Install is the yes to it.
  expect(plugins.install("demo")).toMatchObject({ enabled: true, readme: "# Demo" });
  expect(plugins.shelf().offers).toEqual([]);
  put("demo", { version: "2" }, "2");
  expect(plugins.shelf().offers).toMatchObject([{ installed: true, version: "2" }]);
  for (const id of ["..", "../shelf/demo", "nope", ""]) expect(() => plugins.install(id)).toThrow("not in the folder");
});

test("a plugin from another folder gets nothing of another with its name", () => {
  put("demo");
  plugins.install("demo");
  plugins.choose("demo", { want: { name: "find", address: "https://mine.example/{q}", key: "secret" } });
  const elsewhere = join(base, "elsewhere");
  cpSync(join(shelf, "demo"), elsewhere, { recursive: true });
  expect(plugins.add(elsewhere)).toMatchObject({ enabled: false, wants: [{ address: "https://find.example/{q}", hasKey: false }] });
  // Its own newer version is the same plugin.
  plugins.choose("demo", { enabled: true });
  expect(plugins.add(elsewhere).enabled).toBe(true);
});

test("names that JavaScript uses itself are no plugins", () => {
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

test("the map of before works on, is offered as an update, and keeps the service that the user gave", () => {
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
  const stands = () => plugins.list().map(({ enabled, opens, wants }) => ({ enabled, opens, wants: wants.map(({ name, on, address, hasKey }) => [name, on, address, hasKey]) }));
  const before = stands();
  expect(before).toMatchObject([{ enabled: true, opens: now.attaches[0].for }]);
  expect(before[0]!.wants[2]).toEqual(["route", true, route, true]);
  expect(plugins.page("geo-map")).toContain("old{}</style><body><script>the old map");

  cpSync(join(own, "geo-map"), join(shelf, "geo-map"), { recursive: true, filter: (path) => !path.includes("node_modules") });
  expect(plugins.shelf()).toMatchObject({ broken: [], offers: [{ id: "geo-map", installed: true, enabled: true }] });
  plugins.install("geo-map");
  expect(stands()).toEqual(before);
  expect(plugins.page("geo-map")).not.toContain("the old map");
  expect(existsSync(join(old, "main.js"))).toBe(false);
});

test("an update leaves a plugin on or off, and a type that was switched off stays off", () => {
  const link = (...ids: string[]) => ({ attaches: [{ to: "link.read", run: "dist/view.js", for: ["site.example"], types: ids.map((id) => ({ id, name: id, shows: id, uses: ["find"] })) }] });
  put("demo", link("one"));
  plugins.install("demo");
  plugins.choose("demo", { type: { id: "one", on: false } });
  put("demo", { ...link("one", "two"), version: "2" });
  expect(plugins.install("demo")).toMatchObject({ version: "2", enabled: true, types: [{ on: false }, { on: true }] });
  plugins.choose("demo", { enabled: false });
  put("demo", { version: "3" });
  expect(plugins.install("demo")).toMatchObject({ version: "3", enabled: false });
});
