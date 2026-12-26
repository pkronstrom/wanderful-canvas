import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { boardOf, type OnBoard } from "../src/board.ts";
import { rootOf } from "../src/canvas/folder.ts";
import type { Board } from "../src/plugin-api.ts";
import { Plugins } from "../src/plugins.ts";
import { canSeal } from "../src/sealed.ts";
import type { NewItem, NodeLayout } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

const sealed = test.if(canSeal());
let base: string, root: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base, root } = folders());
  p = await openProject(base, undefined, undefined, "expanded");
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const tab = () => p.map().tabs[0]!.id;
const note = async (text: string, more: Partial<NewItem> = {}) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text, ...more });
  return id;
};
const lay = (...nodes: NodeLayout[]) => p.project.setLayout(nodes, "test");
const box = (board: Board, id: string) => board.boxes.find((one) => one.id === id)!;

// ---- the description

const item = (id: string, more: Partial<OnBoard["items"][number]> = {}): OnBoard["items"][number] => ({ id, kind: "note", title: id, text: "", attached: [], ...more });
const on = (more: Partial<OnBoard>): Board => boardOf({ project: "P", name: "C", conversations: [], items: [], exchanges: [], frames: [], layout: new Map(), ...more });
const at = (...nodes: NodeLayout[]) => new Map(nodes.map((node) => [node.id, node]));

test("a kind that nobody knows is described by its title, place and file", () => {
  const board = on({ items: [item("a", { kind: "hologram", title: "Ship", path: "Ship.holo", file: { hash: "h", mime: "model/holo", size: 1 } })], layout: at({ id: "a", x: 5, y: -6, w: 70, h: 80 }) });
  expect(board.boxes).toEqual([{ id: "a", kind: "hologram", title: "Ship", path: "Ship.holo", mime: "model/holo", x: 5, y: -6, w: 70, h: 80 }]);
});

test("a size or a place that is not stored is worked out, and marked", () => {
  const long = "words ".repeat(100);
  const { boxes } = on({ items: [item("known"), item("short", { text: "a" }), item("long", { text: long }), item("new"), item("closed")], layout: at({ id: "known", x: 0, y: 0, w: 100, h: 100 }, { id: "short", x: 0, y: 200 }, { id: "long", x: 0, y: 400, w: 300 }, { id: "closed", x: 900, y: 0, w: 300, h: 300, open: false }) });
  const of = (id: string) => boxes.find((one) => one.id === id)!;
  expect(boxes.filter((one) => one.guessed).map((one) => one.id)).toEqual(["short", "long", "new", "closed"]);
  expect(of("long").w).toBe(300);
  expect(of("long").h).toBeGreaterThan(of("short").h);
  // It has no place, so it goes where the page would put it: below everything.
  expect(of("new").y).toBeGreaterThan(of("long").y + of("long").h);
  expect(of("closed")).toMatchObject({ closed: true, w: 250 });
  expect(of("closed").h).toBeLessThan(60);
});

test("a box is in the smallest frame around it, and a part has only the frames that it needs", () => {
  const frames = [{ id: "in", title: "In" }, { id: "out", title: "Out" }, { id: "far", title: "Far" }, { id: "lost", title: "No place" }];
  const layout = at({ id: "in", x: 0, y: 0, w: 100, h: 100 }, { id: "out", x: -50, y: -50, w: 500, h: 500 }, { id: "far", x: 2000, y: 0, w: 9, h: 9 }, { id: "a", x: 10, y: 10, w: 20, h: 20 }, { id: "b", x: 200, y: 200, w: 20, h: 20 }, { id: "c", x: 900, y: 0, w: 20, h: 20 });
  const items = [item("a"), item("b"), item("c")];
  expect(on({ items, frames, layout }).boxes.map((one) => one.frame)).toEqual(["in", "out", undefined]);
  expect(on({ items, frames, layout }).frames.map((one) => one.id)).toEqual(["in", "out", "far"]);
  expect(on({ items, frames, layout, part: true })).toMatchObject({ part: true, frames: [{ id: "in" }, { id: "out" }] });
});

test("lines say who made what, who was given it and what branched off, and lead only to what is there", () => {
  const exchanges = [{ id: "e1", conversationId: "talk", sent: true, used: [{ id: "file", kind: "file" as const, title: "f", version: 1 }] }, { id: "e2", conversationId: "gone", sent: true }];
  const conversations = [{ id: "talk", name: "", text: "" }, { id: "branch", name: "B", text: "", from: { exchange: "e1" } }, { id: "lone", name: "L", text: "", from: { exchange: "e2" } }];
  const items = [item("made", { madeBy: "e1" }), item("both", { madeBy: "e1", attached: ["talk", "gone"] }), item("file", { kind: "file" }), item("other", { madeBy: "e2" }), item("ref", { kind: "ref", text: "box/made" }), item("lost", { kind: "ref", text: "box/nowhere" })];
  const board = on({ exchanges: exchanges.slice(0, 1), conversations, items });
  expect(board.lines).toEqual([
    { from: "talk", to: "branch", kind: "branch" }, { from: "talk", to: "made", kind: "made" }, { from: "both", to: "talk", kind: "given" }, { from: "file", to: "talk", kind: "given" },
  ]);
  expect(board.boxes[0]!.title).toBe("New conversation");
  expect([box(board, "ref").to, "to" in box(board, "lost")]).toEqual(["made", false]);
});

test("what lies over others comes later, and a long text that was found is cut", () => {
  const board = on({ items: [item("top"), item("back"), item("page", { kind: "link", text: "https://a.example/", found: "x".repeat(300_000) })], layout: at({ id: "top", z: 3 }, { id: "back", z: -1 }) });
  expect(board.boxes.map((one) => one.id)).toEqual(["back", "page", "top"]);
  expect(box(board, "page")).toMatchObject({ address: "https://a.example/", cut: true });
  expect(box(board, "page").text).toHaveLength(200_000);
});

// ---- of a project

test("hidden and removed boxes are left out, with their names and lines, unless a hidden one is chosen", async () => {
  const [open, secret, gone] = [await note("Open"), await note("SECRET plan"), await note("Gone")];
  await p.project.ask(p.id, crypto.randomUUID(), "About these", [open, secret]);
  await p.ended();
  await p.project.setPrivate(secret, true);
  await p.project.removeItem(gone, true);
  const whole = await p.project.board(tab());
  expect(whole.boxes.map((one) => one.id).sort()).toEqual([p.id, open].sort());
  expect(whole.lines).toEqual([{ from: open, to: p.id, kind: "given" }]);
  expect(box(whole, p.id).text).toContain("## User: About these");
  expect(box(whole, open).path).toBe("Open.md");
  // The answer of the fake model says again what it was given. An answer keeps its words, but nothing else names the box.
  expect(box(whole, p.id).text).toContain("Given: Open\n");
  // A selection has only its own boxes. Hidden ones need a yes, and one that was removed never comes.
  expect((await p.project.board(tab(), { ids: [open, secret, gone] })).boxes.map((one) => one.id)).toEqual([open]);
  expect((await p.project.board(tab(), { ids: [open, secret, gone], hidden: true })).boxes.map((one) => one.id)).toEqual([open, secret]);
  expect((await p.project.board(tab(), { ids: [open, p.id] })).lines).toHaveLength(1);
  // Without a choice, a yes means nothing.
  expect((await p.project.board(tab(), { hidden: true })).boxes).toHaveLength(2);
  await expect(p.project.board(tab(), { ids: [secret] })).rejects.toThrow("nothing here");
  await expect(p.project.board("no-such-tab")).rejects.toThrow("not there");
});

test("a reference to something hidden does not name it", async () => {
  const secret = await note("SECRET plan");
  const ref = await note("", { kind: "ref", text: `box/${secret}` });
  await p.project.setPrivate(secret, true);
  const board = await p.project.board(tab());
  expect(box(board, ref)).toMatchObject({ kind: "ref", title: "Something private" });
  expect("to" in box(board, ref)).toBe(false);
  expect(JSON.stringify(board)).not.toMatch(/SECRET/);
});

test("another canvas of the project stays out, and layout and frames come from the right one", async () => {
  await p.project.addTab("aaaaaaaa-other", "Other");
  const [here, there] = [await note("Here"), await note("There", { tab: "aaaaaaaa-other" })];
  await p.project.setFrame({ id: "frame-1", tab: tab(), title: "Area", removed: false });
  await lay({ id: here, x: 10, y: 10, w: 100, h: 100 }, { id: "frame-1", x: 0, y: 0, w: 500, h: 500 });
  const board = await p.project.board(tab());
  expect(box(board, here)).toMatchObject({ x: 10, w: 100, frame: "frame-1" });
  expect(board.frames).toMatchObject([{ id: "frame-1", title: "Area" }]);
  const other = await p.project.board("aaaaaaaa-other");
  expect(other).toMatchObject({ name: "Other", frames: [], boxes: [{ id: there, path: "Other/There.md" }] });
});

test("paths start from the nearest folder above with that name in it", async () => {
  const id = await note("Plan");
  const path = async (root?: string) => box(await p.project.board(tab(), { root }), id).path;
  expect(await path(".vault-of-tests")).toBe("Plan.md");
  mkdirSync(join(base, ".vault-of-tests"));
  expect([await path(), await path(".vault-of-tests")]).toEqual(["Plan.md", "project/Plan.md"]);
  mkdirSync(join(root, ".vault-of-tests"));
  expect(await path(".vault-of-tests")).toBe("Plan.md");
  expect(rootOf(root, "nothing-has-this-name")).toBe(root);
});

// ---- the script

const FORMATS = [{ id: "list", name: "List", end: ".txt" }, { id: "page", name: "Page", end: ".html", print: true }];
const plugin = (code: string, enabled = true) => {
  const from = join(base, "lister");
  mkdirSync(join(from, "dist"), { recursive: true });
  writeFileSync(join(from, "plugin.json"), JSON.stringify({ api: 2, id: "lister", name: "Lister", version: "1", description: "Lists", attaches: [{ to: "export", run: "dist/export.js", formats: FORMATS }] }));
  writeFileSync(join(from, "dist/export.js"), code);
  const plugins = new Plugins();
  plugins.add(from);
  plugins.choose("lister", { enabled });
  return plugins;
};
const gives = (files: string) => plugin(`export default () => ({ files: ${files} });`).exporter("lister", "list").make(on({}));

sealed("a plugin gets the canvas and gives files", async () => {
  await note("First");
  const plugins = plugin(`export default async ({ format, board }) => ({ files: [{ name: board.name + ".txt", text: format + ": " + board.boxes.map((one) => one.title).join() }] });`);
  expect(plugins.list()[0]).toMatchObject({ does: ["Exports canvases and boxes as List (.txt), Page (.html)"], exports: [{ id: "list", name: "List" }, { id: "page", name: "Page", print: true }] });
  const { make } = plugins.exporter("lister", "list");
  expect(await make(await p.project.board(tab()))).toEqual([{ name: expect.stringMatching(/\.txt$/), text: expect.stringMatching(/^list: .*First/) }]);
}, 20_000);

sealed("what comes back is checked: names, ends, number and size", async () => {
  expect(await gives(`[{ name: "../../a:b.txt", text: "x" }]`)).toEqual([{ name: "a b.txt", text: "x" }]);
  for (const files of ["[]", "undefined", `"x"`, "[null]", `[{ name: "a.txt" }]`, `[{ name: "a.sh", text: "" }]`, `[{ name: "a.txt", text: 1 }]`, `[{ name: "a.txt", text: "" }, { name: "A.TXT", text: "" }]`, `Array.from({ length: 21 }, (_, n) => ({ name: n + ".txt", text: "" }))`])
    await expect(gives(files)).rejects.toThrow("Lister could not export this");
  await expect(gives(`[{ name: "a.txt", text: "x".repeat(5_000_000) }]`)).rejects.toThrow("too much");
}, 60_000);

sealed("a script that fails, asks or looks around gets nothing", async () => {
  const run = (code: string) => plugin(code).exporter("lister", "list").make(on({}));
  await expect(run(`export default () => { throw new Error("No such\\nluck") };`)).rejects.toThrow("Lister could not export this. No such luck");
  await expect(run(`export default async ({ ask }) => { await ask("web"); };`)).rejects.toThrow("asks for nothing");
  await expect(run(`import { readFileSync } from "node:fs"; export default () => ({ files: [{ name: "a.txt", text: readFileSync(${JSON.stringify(join(base, "lister/plugin.json"))}, "utf8") }] });`)).rejects.toThrow("could not export");
}, 30_000);

test("only a plugin that is on exports, and only to its own formats", () => {
  expect(() => plugin("", false).exporter("lister", "list")).toThrow("not on");
  expect(() => plugin("").exporter("lister", "other")).toThrow("not on");
  expect(() => new Plugins().exporter("nobody", "list")).toThrow("not installed");
});
