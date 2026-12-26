import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { commandsOf, findBoxes, findCommands } from "../src/page/find.ts";
import { Project } from "../src/runs.ts";
import { folders, openProject, real } from "./helpers.ts";

let base: string, root: string, p: Awaited<ReturnType<typeof openProject>>;
const never = Project.trash;
const has = Project.hasTrash;
beforeEach(async () => {
  ({ base, root } = folders());
  p = await openProject(base);
});
afterEach(async () => {
  Project.trash = never;
  Project.hasTrash = has;
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const note = (id: string, text: string, tab?: string) => p.project.addItem({ id, kind: "note", text, tab });

test("boxes are found by title first, then by words, on every canvas, but not when they were removed", async () => {
  const main = p.map().tabs[0]!.id;
  await p.project.addTab("research", "Research");
  await p.project.conversation(p.fake.model, "research");
  await note("a", "# Harbour walk\nalong the shore");
  await note("b", "# Rain plan\nThe museum by the HARBOUR, at noon");
  await note("c", "# Harbour food", "research");
  await note("d", "# Harbour, old");
  await p.project.removeItem("d", true);
  const ids = (words: string, tab = main) => findBoxes(p.map(), words, tab).map((one) => one.id);
  expect(ids("harbour")).toEqual(["a", "c", "b"]);
  expect(ids("harbour", "research")).toEqual(["c", "a", "b"]);
  expect(ids("noon rain")).toEqual(["b"]);
  expect(findBoxes(p.map(), "museum", main)[0]!.near).toContain("The museum by the HARBOUR");
  expect(ids("nothing like it")).toEqual([]);
  await p.ask("Which ferry?");
  await p.ended();
  expect(ids("ferry")).toEqual([p.id]);
  await p.ask("Which bakery?");
  await p.ended();
  const [ferry, bakery] = p.map().exchanges.map((one) => one.id);
  const answer = (words: string) => findBoxes(p.map(), words, main)[0]!.answer;
  expect([answer("ferry"), answer("which bakery")]).toEqual([undefined, bakery]);
  expect(ferry).not.toBe(bakery);
  expect(ids("").length).toBe(5);
  await p.project.removeTab("research", true);
  expect(ids("harbour")).toEqual(["a", "b"]);
});

test("a note goes to the Trash with its file, stays away after a restart, and only then cannot be restored", async () => {
  await note("a", "# Scrap\nwords");
  const file = join(root, ".wanderful/Scrap.md");
  expect(existsSync(file)).toBe(true);
  // When the Trash does not take it, it is only removed.
  await expect(p.project.trashItem("a")).rejects.toThrow("Not in tests");
  expect([p.map().items[0]!.removed, p.map().items[0]!.trashed ?? false]).toEqual([true, false]);
  await p.project.removeItem("a", false);
  expect(existsSync(file)).toBe(true);
  const gone: string[] = [];
  Project.trash = async (path) => { gone.push(readFileSync(path, "utf8")); renameSync(path, join(base, "trash.md")); };
  await p.project.trashItem("a");
  await p.project.trashItem("a");
  expect([gone, existsSync(file)]).toEqual([["# Scrap\nwords"], false]);
  await p.project.close();
  p = await openProject(base);
  expect(p.map().items[0]).toMatchObject({ removed: true, trashed: true });
  await expect(p.project.removeItem("a", false)).rejects.toThrow("in the Trash");
  expect(existsSync(file)).toBe(false);
});

test("on a computer without a Trash the file is deleted, and only that one", async () => {
  await note("a", "# Scrap\nwords");
  await note("b", "# Other\nwords");
  await p.project.removeItem("a", true);
  Project.hasTrash = false;
  Project.trash = real;
  await p.project.trashItem("a");
  expect(p.map().items.find((one) => one.id === "a")).toMatchObject({ removed: true, trashed: true });
  expect([...new Bun.Glob("**/Scrap*").scanSync({ cwd: root, dot: true })]).toEqual([]);
  expect(readFileSync(join(root, ".wanderful/Other.md"), "utf8")).toBe("# Other\nwords");
  await expect(p.project.removeItem("a", false)).rejects.toThrow("was deleted");
});

test("a file that was in the project before never goes to the Trash", async () => {
  await Bun.write(join(root, "mine.md"), "mine");
  await p.project.addItem({ id: "m", kind: "file", from: "mine.md" });
  expect(p.map().items[0]!.own).toBe(false);
  await p.project.trashItem("m");
  expect([readFileSync(join(root, "mine.md"), "utf8"), p.map().items[0]!.trashed]).toEqual(["mine", true]);
});

test("what was put back from the Trash stays where it is, and nothing is called trashed that never went", async () => {
  Project.trash = async (path) => renameSync(path, join(base, "trash.md"));
  await note("a", "# Scrap");
  await p.project.trashItem("a");
  renameSync(join(base, "trash.md"), join(root, ".wanderful/Scrap.md"));
  await p.project.close();
  p = await openProject(base);
  expect(existsSync(join(root, ".wanderful/Scrap.md"))).toBe(true);
  // Its file was deleted in Finder first.
  await note("b", "# Other");
  rmSync(join(root, ".wanderful/Other.md"));
  await expect(p.project.trashItem("b")).rejects.toThrow("nothing went to the Trash");
  const b = () => p.map().items.find((one) => one.id === "b")!;
  expect([b().removed, b().trashed ?? false]).toEqual([true, false]);
  await p.project.removeItem("b", false);
  expect(b().removed).toBe(false);
  // A link has no file, so undo brings it back.
  await p.project.addItem({ id: "l", kind: "link", text: "https://example.com/x" });
  await p.project.trashItem("l");
  await p.project.removeItem("l", false);
  expect(p.map().items.find((one) => one.id === "l")!.trashed ?? false).toBe(false);
});

test("what the menus offer is found by its name, also what is behind a row, and by the box it is for", () => {
  const run = () => {};
  const row = (label: string, rows?: string[]) => ({ label, run, ...(rows && { rows: rows.map((label) => ({ label, run })) }) });
  const box = commandsOf({ x: 0, y: 0, title: "Shopping", groups: [[row("Comment here"), row("Copy…", ["Copy the text", "Reference"])], [row("More…", ["Lock"]), row("Remove")]] }, "Shopping");
  expect(box.map(({ label }) => label)).toEqual(["Comment", "Copy the text", "Copy: Reference", "Lock", "Remove"]);
  const all = [...box, { label: "Settings: Plugins", run }];
  const find = (words: string) => findCommands(all, words).map(({ label }) => label);
  expect(find("")).toEqual(all.map(({ label }) => label));
  expect(find("plug set")).toEqual(["Settings: Plugins"]);
  expect(find("REMOVE shop")).toEqual(["Remove"]);
  // The name of a box brings up the box, not everything that can be done with it.
  expect(find("shopping")).toEqual([]);
  expect(find("nothing like it")).toEqual([]);
});
