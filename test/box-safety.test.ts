import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Place } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

// What went wrong once in a review: each of these lost, took or showed something it should not have.
let base: string, root: string, box: string, p: Awaited<ReturnType<typeof openProject>>;
const reopen = async (place: Place = "contained") => void (p = await openProject(base, undefined, undefined, place));
beforeEach(() => {
  ({ base, root } = folders());
  box = join(root, ".wanderful");
});
afterEach(async () => {
  await p.project.close();
  for (const dir of [root, box, join(box, "files")]) if (existsSync(dir)) chmodSync(dir, 0o700);
  Bun.spawnSync(["chflags", "-R", "nouchg", base]);
  rmSync(base, { recursive: true, force: true });
});
const note = async (text: string) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text });
  return id;
};
const item = (id: string) => p.map().items.find((one) => one.id === id)!;
const words = (path: string) => readFileSync(path, "utf8");
/** The database as it was before boxes had files. */
const older = () => {
  const db = new Database(join(base, "home/projects/p/project.db"));
  db.exec("DROP TABLE relation; ALTER TABLE item DROP COLUMN colour; ALTER TABLE layout DROP COLUMN roomy; DROP TABLE export_file; DROP TABLE conversation_file; ALTER TABLE exchange DROP COLUMN model; ALTER TABLE map DROP COLUMN folder; ALTER TABLE map DROP COLUMN folder_ino; ALTER TABLE conversation DROP COLUMN trashed; ALTER TABLE item_version DROP COLUMN sound; ALTER TABLE item_version DROP COLUMN card; ALTER TABLE layout DROP COLUMN z; ALTER TABLE layout DROP COLUMN locked; ALTER TABLE exchange DROP COLUMN skill; DROP TABLE mark; DROP TABLE frame; ALTER TABLE used DROP COLUMN named; ALTER TABLE item DROP COLUMN trashed; ALTER TABLE conversation DROP COLUMN summary; DROP TABLE box_file; ALTER TABLE item DROP COLUMN pinned; ALTER TABLE item DROP COLUMN made_by; ALTER TABLE item DROP COLUMN suggested; ALTER TABLE exchange DROP COLUMN seen; ALTER TABLE conversation DROP COLUMN pinned; ALTER TABLE exchange DROP COLUMN told; ALTER TABLE map DROP COLUMN position; ALTER TABLE map DROP COLUMN removed_at; UPDATE meta SET value = '5' WHERE key = 'schema'");
  db.close();
};

test("a box whose file is gone does not take another file with the same content", async () => {
  await reopen("expanded");
  writeFileSync(join(root, "empty.py"), "");
  writeFileSync(join(root, "mine.txt"), "Same");
  const [one, two] = [await note("Scratch"), await note("Same")];
  await p.project.editItem(one, "");
  rmSync(join(root, "Scratch.md"));
  rmSync(join(root, "Same.md"));
  await p.project.checkFiles();
  expect([item(one).problem, item(two).problem]).toEqual(["missing", "missing"]);
  await p.project.editItem(one, "my words", item(one).stamp);
  await p.project.removeItem(one, true);
  await p.project.removeItem(two, true);
  expect([words(join(root, "empty.py")), words(join(root, "mine.txt"))]).toEqual(["", "Same"]);
});

test("a note renamed elsewhere is edited where it is now, and an editor's backup is not taken for it", async () => {
  await reopen("expanded");
  const dog = await note("Dog");
  renameSync(join(root, "Dog.md"), join(root, "Cat.md"));
  await p.project.editItem(dog, "Dog edited", item(dog).stamp);
  expect([existsSync(join(root, "Dog.md")), words(join(root, "Cat.md"))]).toEqual([false, "Dog edited"]);
  const plan = await note("Plan");
  renameSync(join(root, "Plan.md"), join(root, "Plan.md~"));
  await p.project.checkFiles();
  writeFileSync(join(root, "Plan.md"), "Plan new");
  await p.project.checkFiles();
  expect([item(plan).path, item(plan).text]).toEqual(["Plan.md", "Plan new"]);
});

test.if(process.platform === "darwin")("one file that cannot be moved stays in use, and the others move", async () => {
  await reopen();
  const [one, two] = [await note("One"), await note("Two")];
  Bun.spawnSync(["chflags", "uchg", join(box, "One.md")]);
  await expect(p.project.setPlace("expanded", async () => {})).rejects.toThrow("One.md");
  await p.project.checkFiles();
  expect([p.map().project.place, item(one).problem, item(two).problem]).toEqual(["expanded", undefined, undefined]);
  await p.project.editItem(two, "Two, more", item(two).stamp);
  expect(words(join(root, "Two.md"))).toBe("Two, more");
  Bun.spawnSync(["chflags", "nouchg", join(box, "One.md")]);
  await p.project.close();
  await reopen("expanded");
  expect([item(one).text, item(two).text, existsSync(join(root, "One.md")), existsSync(box)]).toEqual(["One", "Two, more", true, false]);
});

test("a move that goes on after a crash leaves a loose file alone", async () => {
  await reopen();
  const id = await note("Plan");
  writeFileSync(join(box, "Plan 2.md"), "somebody's loose file");
  await p.project.close();
  renameSync(join(box, "Plan.md"), join(root, "Plan 2.md"));
  const db = new Database(join(base, "home/projects/p/project.db"));
  db.exec("UPDATE box_file SET path = 'Plan 2.md'; INSERT INTO meta VALUES ('moving', 'expanded')");
  db.close();
  await reopen("expanded");
  await p.project.checkFiles();
  expect([item(id).text, words(join(root, "Plan 2.md")), words(join(box, "Plan 2.md"))]).toEqual(["Plan", "Plan", "somebody's loose file"]);
});

test("files that cannot be read do not stop questions or the project from opening", async () => {
  await reopen();
  const id = await note("One");
  writeFileSync(join(box, "One.md"), "One changed");
  chmodSync(join(box, "One.md"), 0);
  await p.project.addItem({ id: "bin", kind: "file", name: "x.bin", file: { ...p.project.addFile(new Uint8Array([1, 0])), mime: "" } });
  chmodSync(join(box, "files"), 0);
  await p.ask("hello");
  await p.ended();
  expect([item(id).problem, item("bin").problem]).toEqual(["unreadable", "unreadable"]);
  await p.project.close();
  await reopen();
  await p.ask("hello again");
  await p.ended();
});

test("an upgrade keeps its own copy of large files, and waits for a folder that cannot be written", async () => {
  await reopen();
  const id = await note("Old");
  const large = new Uint8Array(6_000_000).fill(66);
  await p.project.addItem({ id: "big", kind: "file", name: "big.bin", file: { ...p.project.addFile(large), mime: "" } });
  const { hash } = item("big").file!;
  await p.project.close();
  rmSync(box, { recursive: true });
  writeFileSync(join(base, "home/projects/p/files", hash), large);
  older();
  chmodSync(root, 0o500);
  await reopen();
  expect([item(id).text, item(id).path]).toEqual(["Old", undefined]);
  expect(p.map().folder.problem).toContain("may not write");
  chmodSync(root, 0o700);
  for (let round = 0; round < 15; round++) await p.project.checkFiles();
  expect([words(join(box, "Old.md")), existsSync(join(box, "files/big.bin")), existsSync(join(base, "home/projects/p/files", hash))]).toEqual(["Old", true, true]);
});

test("rules in a cloned repo do not bring the canvas into git", async () => {
  Bun.spawnSync(["git", "init", "-q", root]);
  mkdirSync(box);
  writeFileSync(join(box, ".gitignore"), "*\n!*\n!*/\n");
  await reopen();
  await note("Secret");
  expect(Bun.spawnSync(["git", "-C", root, "status", "--porcelain", "-uall"]).stdout.toString()).not.toContain("Secret");
});

test("two pages that begin the same empty note do not overwrite each other", async () => {
  await reopen();
  const id = await note("");
  await p.project.editItem(id, "page one", "");
  await expect(p.project.editItem(id, "page two", "")).rejects.toThrow();
  expect(item(id).text).toBe("page one");
});

test("a hidden box stays hidden when its folder is renamed, and as a note of a hidden conversation", async () => {
  await reopen();
  await p.project.setPrivate(await note("Plan\nhostas"), true);
  renameSync(box, join(root, "w"));
  await p.do(["read", { path: "w/Plan.md" }], ["grep", { pattern: "hostas" }]);
  await p.ended();
  expect(JSON.stringify(p.last().parts.filter((part) => part.type === "tool").map((part) => part.output))).not.toContain("Plan.md:");
  await p.project.setPrivate(p.id, true);
  await p.project.saveConversation(p.id, "saved");
  expect(item("saved").private).toBe(true);
});

test("a removal that fails changes nothing, and a folder in the index's place is left alone", async () => {
  await reopen();
  const id = await note("One");
  mkdirSync(join(box, "Canvas.md"));
  await p.project.writeIndex();
  expect(readdirSync(box)).toContain("Canvas 2.md");
  chmodSync(box, 0o500);
  await expect(p.project.removeItem(id, true)).rejects.toThrow();
  chmodSync(box, 0o700);
  await p.project.close();
  await reopen();
  expect(item(id).removed).toBe(false);
});
