import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tick } from "../src/page/tick.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base, root } = folders());
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const RESEARCH = "aaaaaaaa-research";
const add = async () => {
  await p.project.addTab(RESEARCH, "  Research ");
  await p.project.conversation(p.fake.model, RESEARCH);
};
const on = (tab: string) => p.map().conversations.filter((one) => one.tab === tab);
const note = async (id: string, text: string, tab?: string, pin = false) => (await p.project.addItem({ id, kind: "note", text, tab, pin }), id);
const done = (id: string) => p.until(`the end of ${id}`, () => p.view(id).exchanges.at(-1)?.closed && p.view(id).exchanges.at(-1));
const tool = (id: string) => p.view(id).exchanges.at(-1)!.parts.find((part) => part.type === "tool") as { output: string; box?: { id: string } };
const run = async (id: string, name: string, args: object) => {
  await p.project.ask(id, crypto.randomUUID(), `DO ${JSON.stringify([[name, args]])}`);
  await done(id);
  return tool(id);
};

test("a new canvas has nothing on it, and no conversation is made before one is asked for", async () => {
  await p.project.addTab(RESEARCH, "Research");
  expect([on(RESEARCH), p.map().items]).toEqual([[], []]);
  await p.project.branch({ id: "22222222-b", tab: RESEARCH, questionId: "q", question: "hello", model: p.fake.model });
  await done("22222222-b");
  expect(on(RESEARCH).map((one) => one.id)).toEqual(["22222222-b"]);
});

test("canvases have boxes of their own, and everything comes back after a restart", async () => {
  const main = p.map().tabs[0]!;
  expect([p.map().tabs.length, main.name, p.view().conversation.tab]).toEqual([1, "Main", main.id]);
  await add();
  await add();
  expect(p.map().tabs.map((one) => one.name)).toEqual(["Main", "Research"]);
  expect(on(RESEARCH).length).toBe(1);
  await note("11111111-a", "On research", RESEARCH);
  await p.project.branch({ id: "22222222-b", tab: RESEARCH, questionId: "q", question: "hello" });
  const answer = await done("22222222-b");
  await p.project.branch({ id: "33333333-c", tab: main.id, from: answer.id, questionId: "r", question: "deeper" });
  await done("33333333-c");
  // A branch stays with its parent, whatever the page says.
  expect(p.view("33333333-c").conversation.tab).toBe(RESEARCH);
  await p.project.renameTab(RESEARCH, "Ideas");
  await p.project.orderTabs([RESEARCH, main.id]);
  await p.project.close();
  p = await openProject(base);
  expect(p.map().tabs).toEqual([{ id: RESEARCH, name: "Ideas", removed: false }, { id: main.id, name: "Main", removed: false }]);
  expect([on(RESEARCH).length, p.map().items[0]!.tab]).toEqual([3, RESEARCH]);
});

test("an agent sees its own canvas, only the names of others, and finds the rest by searching", async () => {
  await add();
  const there = on(RESEARCH)[0]!.id;
  await note("11111111-a", "# Fern list\nostrich fern");
  await note("22222222-b", "# Rust notes\nborrow checker", RESEARCH);
  const seen = (await run(there, "canvas", {})).output;
  expect(seen).toContain("Rust notes");
  expect(seen).not.toContain("Fern list");
  expect(seen).toContain('"Main" · 1 conversation, 1 other box');
  expect((await run(there, "canvas", { search: "ostrich" })).output).toContain('"Fern list" in the canvas "Main"');
  expect((await run(there, "canvas_open", { id: "11111111-a" })).output).toContain("ostrich fern");
  const made = (await run(there, "canvas_put", { text: "# Made here" })).box!.id;
  expect(p.map().items.find((one) => one.id === made)!.tab).toBe(RESEARCH);
});

test("pins and the note about an empty canvas are for one canvas", async () => {
  await note("11111111-a", "# Pinned on main", undefined, true);
  await add();
  const there = on(RESEARCH)[0]!.id;
  await p.project.ask(there, "q", "first");
  await done(there);
  const sent = p.fake.sent.at(-1)!;
  expect([sent.includes("Pinned on main"), sent.includes("nothing else on this canvas"), sent.includes("nothing else on the canvas")]).toEqual([false, true, false]);
});

test("a canvas is removed with everything on it and comes back, but never the only one or one where an agent works", async () => {
  const main = p.map().tabs[0]!.id;
  await expect(p.project.removeTab(main, true)).rejects.toThrow("only canvas");
  await add();
  const there = on(RESEARCH)[0]!.id;
  await note("11111111-a", "# Kept\nwords", RESEARCH);
  await p.project.ask(there, "q", `DO ${JSON.stringify([["bash", { command: "echo hi" }]])}`);
  await p.until("a question", () => p.view(there).exchanges.at(-1)?.state === "waiting");
  await expect(p.project.removeTab(RESEARCH, true)).rejects.toThrow("still working");
  await p.project.stop(there);
  await done(there);
  await p.project.removeTab(RESEARCH, true);
  expect(existsSync(join(root, ".wanderful", "Research", "Kept.md"))).toBe(true);
  await expect(note("22222222-b", "late", RESEARCH)).rejects.toThrow("removed");
  expect((await run(p.id, "canvas", { search: "Kept" })).output).toContain("Nothing on the canvas");
  // Its file can still be read, like any other in the folder.
  expect((await run(p.id, "read", { path: ".wanderful/Research/Kept.md" })).output).toContain("words");
  await p.project.removeTab(RESEARCH, false);
  expect((await run(p.id, "canvas", { search: "Kept" })).output).toContain("Kept");
});

test("a project from before there were tabs opens with all of it on Main", async () => {
  await note("11111111-a", "Old note");
  await p.project.close();
  const db = new Database(join(base, "home/projects/p/project.db"));
  const { value } = db.query("SELECT value FROM meta WHERE key = 'schema'").get() as { value: string };
  db.exec("DROP TABLE relation; ALTER TABLE item DROP COLUMN colour; ALTER TABLE layout DROP COLUMN roomy; DROP TABLE export_file; DROP TABLE conversation_file; ALTER TABLE exchange DROP COLUMN model; ALTER TABLE map DROP COLUMN folder; ALTER TABLE map DROP COLUMN folder_ino; ALTER TABLE conversation DROP COLUMN trashed; ALTER TABLE item_version DROP COLUMN sound; ALTER TABLE item_version DROP COLUMN card; ALTER TABLE layout DROP COLUMN z; ALTER TABLE layout DROP COLUMN locked; ALTER TABLE exchange DROP COLUMN skill; DROP TABLE mark; DROP TABLE frame; ALTER TABLE used DROP COLUMN named; ALTER TABLE item DROP COLUMN trashed; ALTER TABLE conversation DROP COLUMN summary; ALTER TABLE map DROP COLUMN position; ALTER TABLE map DROP COLUMN removed_at; UPDATE map SET name = 'Map'");
  db.query("UPDATE meta SET value = ? WHERE key = 'schema'").run(String(Number(value) - 18));
  db.close();
  p = await openProject(base);
  expect(p.map().tabs.map((one) => one.name)).toEqual(["Main"]);
  expect([p.view().conversation.tab, p.map().items[0]!.tab]).toEqual([p.map().tabs[0]!.id, p.map().tabs[0]!.id]);
});

test("a click on a checkbox changes that one, and nothing when it is not certain which", () => {
  const text = "- [ ] one\n- [x] two\n  1. [ ] three\n\n```\n- [ ] code\n```\n> - [X] four";
  expect(tick(text, 0, 4)).toBe(text.replace("[ ] one", "[x] one"));
  expect(tick(text, 1, 4)).toBe(text.replace("[x] two", "[ ] two"));
  expect(tick(text, 2, 4)).toBe(text.replace("[ ] three", "[x] three"));
  expect(tick(text, 3, 4)).toBe(text.replace("[X] four", "[ ] four"));
  expect(tick(text, 0, 5)).toBeUndefined();
  // An example in a block of code that begins on the line of a list item.
  const example = "- ```md\n  - [ ] example\n  ```\n- [ ] real";
  expect(tick(example, 0, 1)).toBe(example.replace("[ ] real", "[x] real"));
});
