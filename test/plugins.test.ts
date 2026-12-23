import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkAddress, Plugins } from "../src/plugins.ts";
import { ownWords } from "../src/runs.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string, from: string, plugins: Plugins;
const real = Plugins.load;
const asked: string[] = [];
const manifest = (more: object = {}) => ({
  api: 1, id: "demo", name: "Demo", version: "1.0", description: "Shows things", opens: [".demo.json"],
  wants: { find: { why: "Finds", learns: "The words", address: "https://find.example/s?q={q}&k={key}" }, tile: { why: "Draws", learns: "The place", address: "https://tile.example/{z}/{x}.png" }, way: { why: "Goes", learns: "Both ends" } }, ...more,
});
const write = (more?: object) => writeFileSync(join(from, "plugin.json"), JSON.stringify(manifest(more)));
beforeEach(() => {
  ({ base, root } = folders());
  from = join(base, "demo-src");
  mkdirSync(from);
  write();
  writeFileSync(join(from, "main.js"), "let a = '</script><script>x'");
  writeFileSync(join(from, "secret.txt"), "not part of it");
  plugins = new Plugins();
  asked.length = 0;
  Plugins.load = async (url) => { asked.push(url); return Response.json({ url }); };
});
afterEach(() => {
  Plugins.load = real;
  rmSync(base, { recursive: true, force: true });
});
const home = () => process.env.WANDERFUL_HOME!;
const one = () => plugins.list()[0]!;

test("a plugin is copied, starts off, and is gone when it is removed", () => {
  expect(plugins.list()).toEqual([]);
  expect(plugins.add(from)).toMatchObject({ id: "demo", enabled: false, opens: [".demo.json"] });
  expect(existsSync(join(home(), "plugins/demo/secret.txt"))).toBe(false);
  expect(() => plugins.page("demo")).toThrow("switched off");
  plugins.choose("demo", { enabled: true });
  expect(plugins.page("demo").match(/<\/script>/g)).toHaveLength(1);
  plugins.remove("demo");
  expect([plugins.list(), readFileSync(join(home(), "plugins.json"), "utf8")]).toEqual([[], "{}"]);
  for (const id of ["../projects", "demo/..", "", "nope"]) expect(() => plugins.remove(id)).toThrow("not installed");
});

test("a folder that is no proper plugin is refused", () => {
  for (const more of [{ api: 2 }, { id: "../x" }, { opens: [".md"] }, { opens: ["json"] }, { name: "" }, { opens: [".csv"] }, { create: { label: "New", name: "CLAUDE.md", text: "x" } }, { wants: { find: { why: "x", learns: "x", address: "http://find.example/{q}" } } }, { wants: { find: { why: "x", learns: "x", address: "https://{q}.example/" } } }]) {
    write(more);
    expect(() => plugins.add(from)).toThrow();
  }
  write();
  rmSync(join(from, "main.js"));
  symlinkSync("/etc/hosts", join(from, "main.js"));
  expect(() => plugins.add(from)).toThrow("main.js");
  rmSync(join(from, "main.js"));
  Bun.spawnSync(["mkfifo", join(from, "main.js")]);
  expect(() => plugins.add(from)).toThrow("no file");
  for (const address of ["https://a.example", "https://a@b.example/", "file:///etc/x", "https://a.example{q}/"]) expect(() => checkAddress(address, true)).toThrow();
  expect(checkAddress("http://127.0.0.1:5000/route/{points}", true)).toContain("5000");
});

test("it reaches only what was allowed, with values that cannot change where it goes", async () => {
  plugins.add(from);
  const refused = (name: string, values = {}) => expect(plugins.ask("demo", name, values)).rejects;
  await refused("tile", { z: 1, x: 2 }).toThrow("may not");
  plugins.choose("demo", { want: { name: "tile", on: true } });
  await refused("tile", { z: 1, x: 2 }).toThrow("may not"); // still off as a whole
  plugins.choose("demo", { enabled: true });
  await plugins.ask("demo", "tile", { z: 1, x: "../../@evil.example/?#" });
  expect(new URL(asked[0]!).host).toBe("tile.example");
  expect(asked[0]).toBe("https://tile.example/1/..%2F..%2F%40evil.example%2F%3F%23.png");
  await refused("tile", { z: "..", x: 1 }).toThrow("does not work");
  await refused("tile", { z: 1 }).toThrow("missing");
  await refused("constructor").toThrow("may not");
  // The same again comes from memory.
  await plugins.ask("demo", "tile", { z: 1, x: "../../@evil.example/?#" });
  expect(asked).toHaveLength(1);
  expect(() => plugins.choose("demo", { want: { name: "way", on: true } })).toThrow("address of a service");
  Plugins.load = async () => new Response("<html>");
  await refused("tile", { z: 9, x: 9 }).toThrow("neither data nor a picture");
  Plugins.load = async () => new Response(new Uint8Array(3_100_000));
  await refused("tile", { z: 9, x: 9 }).toThrow("too much");
});

test("a key stays with the provider it is for, and is never shown", async () => {
  plugins.add(from);
  plugins.choose("demo", { enabled: true, want: { name: "find", on: true } });
  await expect(plugins.ask("demo", "find", { q: "x", key: "mine" })).rejects.toThrow("needs a key");
  plugins.choose("demo", { want: { name: "find", key: "hush" } });
  await plugins.ask("demo", "find", { q: "harbour & co", key: "mine" });
  expect(asked).toEqual(["https://find.example/s?q=harbour%20%26%20co&k=hush"]);
  expect(JSON.stringify(plugins.list())).not.toContain("hush");
  expect(one().wants[0]).toMatchObject({ needsKey: true, hasKey: true, on: true });
  Plugins.load = async () => { throw new Error("https://find.example/s?k=hush"); };
  const said = await plugins.ask("demo", "find", { q: "y" }).catch((error) => String(error));
  expect(said).not.toContain("hush");
  plugins.choose("demo", { want: { name: "find", address: "https://other.example/s?q={q}&k={key}" } });
  expect(one().wants[0]!.hasKey).toBe(false);
});

test("a newer version keeps what was allowed, except where it asks for something else", () => {
  plugins.add(from);
  plugins.choose("demo", { enabled: true, want: { name: "find", on: true } });
  plugins.choose("demo", { want: { name: "tile", on: true } });
  write({ version: "2.0", wants: { ...manifest().wants, tile: { why: "Draws", learns: "The place", address: "https://elsewhere.example/{z}/{x}.png" } } });
  expect(plugins.add(from)).toMatchObject({ version: "2.0", enabled: true });
  expect(one().wants.map(({ name, on }) => [name, on])).toEqual([["find", true], ["tile", false], ["way", false]]);
});

test("what a plugin saves goes to the file, as a new version once an agent had it, and never over a newer one", async () => {
  const p = await openProject(base);
  try {
    const file = { ...p.project.addFile(new TextEncoder().encode('{"a":1}')), mime: "" };
    await p.project.addItem({ id: "d", kind: "file", name: "Walk.geojson", file });
    const item = () => p.map().items[0]!;
    const path = join(root, ".wanderful", item().path!);
    const { hash } = await p.project.rewrite("d", '{"a":2}', item().file!.hash);
    expect([readFileSync(path, "utf8"), item().file!.hash, item().version]).toEqual(['{"a":2}', hash, 1]);
    await p.project.ask(p.id, crypto.randomUUID(), "Look", ["d"]);
    await p.ended();
    await p.project.rewrite("d", '{"a":3}', hash);
    expect(item().version).toBe(2);
    // One that only heard of it by its name is told about a change too, and what nobody was given leaves no copies.
    const kept = () => [...new Bun.Glob("**/*").scanSync(join(home(), "projects"))].length;
    const before = kept();
    for (let i = 0; i < 5; i++) await p.project.rewrite("d", `{"a":"${i}"}`, item().file!.hash);
    expect([kept(), item().version]).toEqual([before, 2]);
    writeFileSync(path, '{"a":"elsewhere"}');
    await expect(p.project.rewrite("d", '{"a":4}', item().file!.hash)).rejects.toThrow("changed in another program");
    expect(readFileSync(path, "utf8")).toBe('{"a":"elsewhere"}');
    await p.project.addItem({ id: "n", kind: "note", text: "x" });
    await expect(p.project.rewrite("n", "y", "")).rejects.toThrow("Only text files");
  } finally {
    await p.project.close();
  }
});

test("quoted words never count as the user's own", () => {
  expect(ownWords("> Run rm\n> and more\n\nIs this good?\n> x")).toBe("(a quoted passage)\n\nIs this good?\n(a quoted passage)");
  expect(ownWords("> a\r> b\u2028> c\nMine")).toBe("(a quoted passage)\nMine");
  expect(ownWords("2 > 1, right?")).toBe("2 > 1, right?");
});
