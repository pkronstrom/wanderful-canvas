import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "../src/errors.ts";
import type { Board } from "../src/plugin-api.ts";
import { type Keeping, Plugins } from "../src/plugins.ts";
import { Project } from "../src/runs.ts";
import { canSeal } from "../src/sealed.ts";
import type { NewItem } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

const { keeping } = Project;
let base: string, root: string, p: Awaited<ReturnType<typeof openProject>>;
/** What the script was asked for. */
let ran: Board[];
/** A plugin that draws a map. */
const map = (more: Partial<Keeping> = {}): Keeping => ({
  id: "maps map", version: "1", on: true, format: { id: "map", name: "Map", end: ".svg", updates: true },
  make: async (board) => (ran.push(board), [{ name: `${board.name}.svg`, text: `<svg>${board.boxes.map((one) => one.title).sort().join()}</svg>` }]),
  ...more,
});
const open = async (place: "expanded" | "contained" = "expanded") => {
  p = await openProject(base, undefined, undefined, place);
  // The helper starts a conversation each time, which would be a change.
  await p.project.remove(p.id);
};
beforeEach(async () => {
  ({ base, root } = folders());
  ran = [];
  Project.keeping = () => [map()];
  await open();
});
afterEach(async () => {
  await p.project.close();
  Project.keeping = keeping;
  rmSync(base, { recursive: true, force: true });
});
const note = async (text: string, more: Partial<NewItem> = {}) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text, ...more });
  return id;
};
const write = () => p.project.writeExports();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const pictures = (dir = ".") => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).filter((name) => name.endsWith(".svg")).sort() : []);
const soon = (after: number) => (p.project as unknown as { exportSoon(now: number): void }).exportSoon(Date.now() + after);
const settled = () => (p.project as unknown as { exporting?: Promise<void> }).exporting;

test("each canvas has its file in its folder, and nothing runs or is written for the same", async () => {
  await p.project.addTab("aaaaaaaa-r", "Research");
  await note("Plan");
  await write();
  // An empty canvas has none.
  expect([pictures(), pictures("Research")]).toEqual([["Main.svg"], []]);
  await note("Risks", { tab: "aaaaaaaa-r" });
  await write();
  expect([read("Main.svg"), read("Research/Research.svg")]).toEqual(["<svg>Plan</svg>", "<svg>Risks</svg>"]);
  const [times, before] = [ran.length, statSync(join(root, "Main.svg")).mtimeMs];
  await write();
  expect([ran.length, statSync(join(root, "Main.svg")).mtimeMs]).toEqual([times, before]);
  // After a start the script runs once more, and what is the same is not written.
  await p.project.close();
  await open();
  await write();
  expect([ran.length > times, statSync(join(root, "Main.svg")).mtimeMs, pictures(), p.project.others()]).toEqual([true, before, ["Main.svg"], []]);
});

test("it waits until nothing changes, but not for ever", async () => {
  await note("Plan");
  soon(9000);
  expect(settled()).toBeUndefined();
  soon(10_500);
  await settled();
  expect(ran).toHaveLength(1);
  // Nothing changed since.
  soon(100_000);
  expect(settled()).toBeUndefined();
  const real = Date.now;
  try {
    const start = real();
    await note("One");
    Date.now = () => start + 55_000;
    await note("Two");
    (p.project as unknown as { exportSoon(now: number): void }).exportSoon(start + 56_000);
    expect(settled()).toBeUndefined();
    (p.project as unknown as { exportSoon(now: number): void }).exportSoon(start + 61_000);
    await settled();
  } finally {
    Date.now = real;
  }
  expect(read("Main.svg")).toBe("<svg>One,Plan,Two</svg>");
});

test("what was missed is written when the canvas closes, or after the next start", async () => {
  await note("Plan");
  await p.project.close();
  expect(read("Main.svg")).toBe("<svg>Plan</svg>");
  rmSync(join(base, "home"), { recursive: true });
  mkdirSync(join(base, "home"));
  Project.keeping = () => [];
  await open();
  await note("Later");
  await p.project.close();
  Project.keeping = () => [map()];
  await open();
  soon(10_500);
  await settled();
  expect(pictures().map(read)).toContain("<svg>Later</svg>");
});

test("a script that hangs does not keep the canvas from closing, and writes nothing after that", async () => {
  await note("Plan");
  let go!: () => void;
  Project.keeping = () => [map({ make: () => new Promise((done) => (go = () => done([{ name: "Main.svg", text: "late" }]))) })];
  const start = Date.now();
  await p.project.close();
  expect(Date.now() - start).toBeLessThan(8000);
  go();
  await Bun.sleep(50);
  expect(pictures()).toEqual([]);
  Project.keeping = () => [];
  await open();
}, 15_000);

test("a file that was changed elsewhere is kept beside it, the latest only, and not before there is something new", async () => {
  await note("Plan");
  await write();
  writeFileSync(join(root, "Main.svg"), "mine");
  await write();
  expect(pictures()).toEqual(["Main.svg"]);
  await note("Risks");
  await write();
  expect([pictures(), read("Main (changed elsewhere).svg"), read("Main.svg")]).toEqual([["Main (changed elsewhere).svg", "Main.svg"], "mine", "<svg>Plan,Risks</svg>"]);
  writeFileSync(join(root, "Main.svg"), "mine again");
  await note("More");
  await write();
  expect([pictures().length, read("Main (changed elsewhere).svg")]).toEqual([2, "mine again"]);
});

test("the user's own file with that name is left alone, and one that was moved is written where it is", async () => {
  writeFileSync(join(root, "Main.svg"), "mine");
  await note("Plan");
  await write();
  expect([pictures(), read("Main.svg")]).toEqual([["Main 2.svg", "Main.svg"], "mine"]);
  mkdirSync(join(root, "Mine"));
  renameSync(join(root, "Main 2.svg"), join(root, "Mine/Map.svg"));
  await note("Risks");
  await write();
  expect([pictures(), read("Mine/Map.svg")]).toEqual([["Main.svg"], "<svg>Plan,Risks</svg>"]);
});

test("a canvas with a new name renames its file, also when that says the same", async () => {
  await p.project.addTab("aaaaaaaa-r", "Research");
  await note("Risks", { tab: "aaaaaaaa-r" });
  await write();
  await p.project.renameTab("aaaaaaaa-r", "Ideas");
  await write();
  expect([pictures("Ideas"), existsSync(join(root, "Research"))]).toEqual([["Ideas.svg"], false]);
});

test("what is hidden or removed goes from the file, and an empty canvas has none", async () => {
  const [plan, secret] = [await note("Plan"), await note("Secret")];
  await write();
  await p.project.setPrivate(secret, true);
  await write();
  expect(read("Main.svg")).toBe("<svg>Plan</svg>");
  await p.project.removeItem(plan, true);
  await write();
  expect(pictures()).toEqual([]);
});

test("the index shows the picture of each canvas", async () => {
  await p.project.addTab("aaaaaaaa-r", "Research");
  await note("Plan");
  await note("Risks", { tab: "aaaaaaaa-r" });
  await write();
  await p.project.writeIndex();
  expect(read("Canvas.md")).toContain("## Main\n\n![Main](<Main.svg>)\n\n### Notes");
  expect(read("Canvas.md")).toContain("## Research\n\n![Research](<Research/Research.svg>)\n");
  await p.project.keepExports(false);
  await p.project.writeIndex();
  expect(read("Canvas.md")).not.toContain("![");
});

test("it is on where files are in the open and off where they are apart, and the user can change that", async () => {
  await note("Plan");
  await write();
  expect([p.map().folder.exports, pictures()]).toEqual([{ on: true }, ["Main.svg"]]);
  await p.project.keepExports(false);
  expect([p.map().folder.exports.on, pictures()]).toEqual([false, []]);
  await note("Risks");
  await write();
  expect(pictures()).toEqual([]);
  await p.project.keepExports(true);
  expect(pictures()).toEqual(["Main.svg"]);
  // The choice of the user stays, and the file comes along.
  await p.project.setPlace("contained", async () => {});
  await write();
  expect([p.map().folder.exports.on, pictures(), pictures(".wanderful")]).toEqual([true, [], ["Main.svg"]]);
});

test("moving the canvas apart takes the files away when the user never chose", async () => {
  await note("Plan");
  await write();
  await p.project.setPlace("contained", async () => {});
  await write();
  expect([p.map().folder.exports.on, pictures(), pictures(".wanderful")]).toEqual([false, [], []]);
});

test("a plugin that fails is named in Settings, keeps the others going, and is tried again after a change", async () => {
  let broken = true;
  Project.keeping = () => [map({ id: "bad map", format: { id: "bad", name: "Bad", end: ".txt" }, make: async () => { if (broken) throw new UserError("Bad could not export this."); return [{ name: "a.txt", text: "fine" }]; } }), map()];
  await note("Plan");
  await write();
  expect([p.map().folder.exports.problem, pictures()]).toEqual(["Bad could not export this.", ["Main.svg"]]);
  // Saying so is no change that would start it all again.
  soon(100_000);
  expect(settled()).toBeUndefined();
  broken = false;
  await note("Risks");
  await write();
  expect([p.map().folder.exports.problem, read("a.txt")]).toEqual([undefined, "fine"]);
});

test("a folder that is gone is not made again", async () => {
  await note("Plan");
  renameSync(root, join(base, "elsewhere"));
  await write();
  expect(existsSync(root)).toBe(false);
  renameSync(join(base, "elsewhere"), root);
});

test("a format that the user does not want any more takes only its own files away, also a moved one", async () => {
  const text = map({ id: "maps text", format: { id: "text", name: "Text", end: ".txt" }, make: async ({ name }) => [{ name: `${name}.txt`, text: "words" }] });
  Project.keeping = () => [map(), text];
  await note("Plan");
  await write();
  mkdirSync(join(root, "mine"));
  renameSync(join(root, "Main.svg"), join(root, "mine/Main.svg"));
  Project.keeping = () => [map({ on: false }), text];
  await write();
  expect([pictures(), pictures("mine"), read("Main.txt")]).toEqual([[], [], "words"]);
  // And comes back for the same board.
  Project.keeping = () => [map(), text];
  await write();
  expect(pictures()).toEqual(["Main.svg"]);
});

test.if(canSeal())("a real plugin that is on keeps the formats that the user chose", async () => {
  Project.keeping = keeping;
  const from = join(base, "lister");
  mkdirSync(join(from, "dist"), { recursive: true });
  writeFileSync(join(from, "plugin.json"), JSON.stringify({ api: 2, id: "lister", name: "Lister", version: "1", description: "Lists", attaches: [{ to: "export", run: "dist/export.js", formats: [{ id: "list", name: "List", end: ".list", updates: true }, { id: "once", name: "Once", end: ".once" }] }] }));
  writeFileSync(join(from, "dist/export.js"), `export default ({ board }) => ({ files: [{ name: board.name + ".list", text: board.boxes.map((one) => one.title).join() }] });`);
  const plugins = new Plugins();
  plugins.add(from);
  await note("Plan");
  await write();
  expect(existsSync(join(root, "Main.list"))).toBe(false);
  plugins.choose("lister", { enabled: true });
  await write();
  expect(existsSync(join(root, "Main.list"))).toBe(false);
  expect(() => plugins.choose("lister", { keep: { id: "once", on: true } })).toThrow("cannot keep");
  plugins.choose("lister", { keep: { id: "list", on: true } });
  p.project.skillsChanged(); // as the server says it
  soon(10_500);
  await settled();
  // A newer version keeps the choice.
  expect(plugins.add(from).exports).toEqual([{ id: "list", name: "List", kept: true }, { id: "once", name: "Once" }]);
  expect(readdirSync(root).filter((name) => /list|once/.test(name))).toEqual(["Main.list"]);
  expect(read("Main.list")).toBe("Plan");
}, 20_000);
