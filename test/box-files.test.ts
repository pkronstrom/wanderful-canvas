import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Changed, UserError } from "../src/errors.ts";
import { give } from "../src/items.ts";
import type { NewItem } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string, box: string;
let p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base, root } = folders());
  box = join(root, ".wanderful");
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const bytes = (text: string) => new TextEncoder().encode(text);
const words = (path: string) => readFileSync(join(box, path), "utf8");
const outside = (path: string, text: string | Uint8Array) => writeFileSync(join(box, path), text);
const names = (dir = box) => readdirSync(dir).filter((name) => name !== ".gitignore").sort();
const add = async (item: Omit<NewItem, "id">) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, ...item });
  return id;
};
const note = (text: string, attach?: string) => add({ kind: "note", text, attach });
const file = (content: Uint8Array | string, name: string) => add({ kind: "file", name, file: { ...p.project.addFile(typeof content === "string" ? bytes(content) : content), mime: "" } });
const item = (id: string) => p.map().items.find((one) => one.id === id)!;
const ask = async (question: string, items: string[] = []) => {
  await p.project.ask(p.id, crypto.randomUUID(), question, items);
  return p.until("the end", () => p.last()?.closed && p.last());
};
const store = () => new Database(join(base, "home/projects/p/project.db"));
/** Stops the app, does something to what it left, and starts it again. */
const restart = async (between: () => void = () => {}, place?: "expanded" | "contained") => {
  await p.project.close();
  between();
  p = await openProject(base, undefined, undefined, place);
};
const later = async (work: () => Promise<void>) => {
  const now = Date.now;
  Date.now = () => now() + 6000;
  try {
    await work();
  } finally {
    Date.now = now;
  }
};

test("a note is a Markdown file with exactly its words", async () => {
  const one = await note("# Garden plan\n\nFerns");
  expect(words("Garden plan.md")).toBe("# Garden plan\n\nFerns");
  expect(item(one).path).toBe("Garden plan.md");
  const empty = await note("");
  expect([item(empty).path, names().length]).toEqual([undefined, 1]);
  await p.project.editItem(empty, "Later");
  expect(words(item(empty).path!)).toBe("Later");
  await p.project.editItem(empty, "");
  expect(words(item(empty).path!)).toBe("");
});

test("dropped files go to files/ and keep their name", async () => {
  const [one, two] = [await file("1", "a.pdf"), await file("2", "a.pdf")];
  expect([item(one).path, item(two).path]).toEqual(["files/a.pdf", "files/a 2.pdf"]);
  expect([words("files/a.pdf"), words("files/a 2.pdf")]).toEqual(["1", "2"]);
});

test("the file is renamed after its note, but not while typing", async () => {
  const id = await note("Pla");
  await p.project.editItem(id, "Plan for May");
  await p.project.checkFiles();
  expect(item(id).path).toBe("Pla.md");
  await later(() => p.project.checkFiles());
  expect([item(id).path, words("Plan for May.md"), names()]).toEqual(["Plan for May.md", "Plan for May", ["Plan for May.md"]]);
});

test("removing takes the file away and restoring brings it back", async () => {
  const id = await note("Plan");
  outside("Plan.md", "Plan\nchanged elsewhere");
  await p.project.removeItem(id, true);
  expect(names()).toEqual([]);
  await note("Plan");
  await p.project.removeItem(id, false);
  expect([item(id).path, words("Plan 2.md"), item(id).text]).toEqual(["Plan 2.md", "Plan\nchanged elsewhere", "Plan\nchanged elsewhere"]);
});

test("a file over 5 MB is stored once and can still be opened", async () => {
  const big = new Uint8Array(5_000_001).fill(65);
  const id = await file(big, "big.txt");
  const { hash } = item(id).file!;
  expect(existsSync(join(base, "home/projects/p/files", hash))).toBe(false);
  expect((await p.project.file(hash))!.length).toBe(big.length);
  rmSync(join(box, "files/big.txt"));
  await p.project.checkFiles();
  expect(item(id).problem).toBe("missing");
  await expect(p.project.recoverItem(id)).rejects.toThrow("cannot be brought back");
});

test("when writing fails nothing is claimed", async () => {
  const id = await note("Plan");
  chmodSync(box, 0o500);
  try {
    await expect(note("Other")).rejects.toThrow(UserError);
    await expect(p.project.editItem(id, "Plan two")).rejects.toThrow(UserError);
  } finally {
    chmodSync(box, 0o700);
  }
  expect([p.map().items.length, item(id).text, words("Plan.md")]).toEqual([1, "Plan", "Plan"]);
  await restart();
  expect([p.map().items.length, names()]).toEqual([1, ["Plan.md"]]);
});

test("an edit elsewhere is a new version, and a connected note goes again", async () => {
  const id = await note("Plan\nferns", p.id);
  await ask("first", [id]);
  outside("Plan.md", "Plan\nhostas");
  const done = await ask("second", [id]);
  expect(done.used).toMatchObject([{ id, version: 2 }]);
  expect(p.answer()).toContain("hostas");
  expect(p.view().exchanges[0]!.used).toMatchObject([{ id, version: 1 }]);
});

test("a rename elsewhere is followed, and the name stays the user's", async () => {
  const id = await note("Plan");
  mkdirSync(join(box, "sub"));
  renameSync(join(box, "Plan.md"), join(box, "sub/My own.md"));
  await p.project.checkFiles();
  expect(item(id)).toMatchObject({ path: "sub/My own.md", text: "Plan", version: 1 });
  await p.project.editItem(id, "Something else");
  await later(() => p.project.checkFiles());
  expect([item(id).path, words("sub/My own.md")]).toEqual(["sub/My own.md", "Something else"]);
});

test("a deleted file is missing, and its text can be brought back", async () => {
  const id = await note("Plan");
  rmSync(join(box, "Plan.md"));
  await p.project.checkFiles();
  expect(item(id)).toMatchObject({ problem: "missing", text: "Plan" });
  // Agents hear that these may not be the newest words.
  expect(await p.project.pickup(item(id).tab, { open: id })).toContain("the last words known");
  expect(give(item(id)).sent).toContain("the last words known");
  await p.project.recoverItem(id);
  expect(await p.project.pickup(item(id).tab, { open: id })).not.toContain("the last words known");
  expect([item(id).problem, words("Plan.md")]).toEqual([undefined, "Plan"]);
  await expect(p.project.recoverItem(id)).rejects.toThrow(UserError);
});

test("saving over someone else's change is refused and loses nothing", async () => {
  const id = await note("Plan");
  const { stamp } = item(id);
  outside("Plan.md", "Theirs");
  const error = await p.project.editItem(id, "Mine", stamp).catch((error) => error);
  expect(error).toBeInstanceOf(Changed);
  expect([error.text, words("Plan.md"), item(id).text]).toEqual(["Theirs", "Theirs", "Theirs"]);
  // The page now chooses to keep its own words.
  await p.project.editItem(id, "Mine", error.stamp);
  expect(words("Plan.md")).toBe("Mine");
  const db = store();
  expect(db.query("SELECT text FROM item_version ORDER BY number").values().flat()).toContain("Theirs");
  db.close();
});

test("line endings and a byte order mark survive", async () => {
  const id = await note("Plan");
  const windows = "\ufeffa\r\nb";
  outside("Plan.md", windows);
  await p.project.checkFiles();
  expect(item(id).text).toBe("a\nb");
  expect(words("Plan.md")).toBe(windows);
  await p.project.editItem(id, "a\nc", item(id).stamp);
  expect(words("Plan.md")).toBe("\ufeffa\r\nc");
});

test("a file that is no longer text, or too long, is unreadable, not emptied", async () => {
  const id = await note("Plan");
  for (const content of [new Uint8Array([1, 0, 255]), bytes("x".repeat(400_001))]) {
    outside("Plan.md", content);
    await p.project.checkFiles();
    expect(item(id)).toMatchObject({ problem: "unreadable", text: "Plan" });
    await expect(p.project.editItem(id, "Mine")).rejects.toThrow(UserError);
    expect(statSync(join(box, "Plan.md")).size).toBe(content.length);
  }
  outside("Plan.md", "Fine again");
  await p.project.checkFiles();
  expect(item(id)).toMatchObject({ problem: undefined, text: "Fine again" });
});

test("an older canvas gets its files once, after a backup", async () => {
  const [one, gone] = [await note("Old note"), await note("Gone")];
  const picture = await file("dots", "dots.bin");
  await p.project.removeItem(gone, true);
  await restart(() => {
    rmSync(box, { recursive: true });
    rmSync(join(base, "home/projects/p/bin"), { recursive: true });
    const db = store();
    db.exec("DROP TABLE relation; ALTER TABLE item DROP COLUMN colour; ALTER TABLE layout DROP COLUMN roomy; DROP TABLE export_file; DROP TABLE conversation_file; ALTER TABLE exchange DROP COLUMN model; ALTER TABLE map DROP COLUMN folder; ALTER TABLE map DROP COLUMN folder_ino; ALTER TABLE conversation DROP COLUMN trashed; ALTER TABLE item_version DROP COLUMN sound; ALTER TABLE item_version DROP COLUMN card; ALTER TABLE layout DROP COLUMN z; ALTER TABLE layout DROP COLUMN locked; ALTER TABLE exchange DROP COLUMN skill; DROP TABLE mark; DROP TABLE frame; ALTER TABLE used DROP COLUMN named; ALTER TABLE item DROP COLUMN trashed; ALTER TABLE conversation DROP COLUMN summary; DROP TABLE box_file; ALTER TABLE item DROP COLUMN pinned; ALTER TABLE item DROP COLUMN made_by; ALTER TABLE item DROP COLUMN suggested; ALTER TABLE exchange DROP COLUMN seen; ALTER TABLE conversation DROP COLUMN pinned; ALTER TABLE exchange DROP COLUMN told; ALTER TABLE map DROP COLUMN position; ALTER TABLE map DROP COLUMN removed_at; UPDATE meta SET value = '5' WHERE key = 'schema'");
    db.close();
  });
  expect([names(), item(one).path, item(picture).path]).toEqual([["Old note.md", "files"], "Old note.md", "files/dots.bin"]);
  expect(readdirSync(join(base, "home/projects/p/backups")).length).toBe(1);
  const before = statSync(join(box, "Old note.md")).mtimeMs;
  await restart();
  expect(statSync(join(box, "Old note.md")).mtimeMs).toBe(before);
  await p.project.removeItem(gone, false);
  expect(words("Gone.md")).toBe("Gone");
});

test("a crash at any point of adding or changing leaves one good file", async () => {
  const id = await note("Plan");
  const sql = (text: string) => {
    const db = store();
    db.exec(text);
    db.close();
  };
  // After the row, before the file.
  await restart(() => (sql("UPDATE box_file SET hash = NULL"), rmSync(join(box, "Plan.md"))));
  expect([names(), words("Plan.md")]).toEqual([["Plan.md"], "Plan"]);
  // After the file, before its stamp.
  await restart(() => sql("UPDATE box_file SET hash = NULL"));
  expect([names(), item(id).path]).toEqual([["Plan.md"], "Plan.md"]);
  // The same, but the name was taken by somebody else.
  await restart(() => (sql("UPDATE box_file SET hash = NULL"), outside("Plan.md", "somebody else")));
  expect([names(), item(id).path, words("Plan.md"), words("Plan 2.md")]).toEqual([["Plan 2.md", "Plan.md"], "Plan 2.md", "somebody else", "Plan"]);
  // After the file was renamed, before that was stored.
  await restart(() => renameSync(join(box, "Plan 2.md"), join(box, "Plan 7.md")));
  await p.project.checkFiles();
  expect(item(id)).toMatchObject({ path: "Plan 7.md", problem: undefined });
  // After a change was written, before its version was stored.
  await restart(() => outside("Plan 7.md", "Plan changed"));
  await p.project.checkFiles();
  expect(item(id).text).toBe("Plan changed");
  // Removed in the database, still in the folder.
  await restart(() => sql(`UPDATE item SET removed_at = 1 WHERE id = '${id}'`));
  expect(names()).toEqual(["Plan.md"]);
});

test("switching moves only what belongs to boxes", async () => {
  const [one, two] = [await note("Plan"), await file("x", "x.bin")];
  outside("own.txt", "own");
  writeFileSync(join(root, "Plan.md"), "the project's own");
  let stored = "";
  await p.project.setPlace("expanded", async () => void (stored = "expanded"));
  expect(stored).toBe("expanded");
  expect([item(one).path, item(two).path, p.map().project.place]).toEqual(["Plan 2.md", "files/x.bin", "expanded"]);
  expect([names(root), names()]).toEqual([[".wanderful", "Plan 2.md", "Plan.md", "files"], ["own.txt"]]);
  expect(readFileSync(join(root, "Plan.md"), "utf8")).toBe("the project's own");
  rmSync(join(box, "own.txt"));
  await p.project.setPlace("contained", async () => {});
  expect([names(root), names()]).toEqual([[".wanderful", "Plan.md"], ["Plan 2.md", "files"]]);
  await p.project.setPlace("expanded", async () => {});
  expect(existsSync(box)).toBe(false);
});

test("a switch that was cut off is finished at the next start", async () => {
  const [one, two] = [await note("Plan"), await note("Other")];
  await restart(() => {
    const db = store();
    db.exec("INSERT INTO meta VALUES ('moving', 'expanded')");
    db.close();
    // One file had moved under another name, because the project has a Plan.md of its own.
    writeFileSync(join(root, "Plan.md"), "the project's own");
    renameSync(join(box, "Plan.md"), join(root, "Plan 2.md"));
  }, "expanded");
  expect([item(one).path, item(two).path, existsSync(box)]).toEqual(["Plan 2.md", "Other.md", false]);
  await p.project.checkFiles();
  expect([item(one).text, readFileSync(join(root, "Plan.md"), "utf8")]).toEqual(["Plan", "the project's own"]);
});

test("file tools leave out a hidden box, but not for the conversation that was given it", async () => {
  const id = await note("Plan\nhostas in the shade");
  writeFileSync(join(root, "free.md"), "hostas too");
  await p.project.setPrivate(id, true);
  const said = async (...calls: [string, Record<string, unknown>][]) => {
    await p.do(...calls);
    await p.ended();
    return p.tools().map((tool) => tool.output);
  };
  const path = ".wanderful/Plan.md";
  const [found, grepped, one, ...refused] = await said(["find", {}], ["grep", { pattern: "hostas" }], ["grep", { pattern: "hostas", path }], ["read", { path }], ["read", { path: ".wanderful/PLAN.md" }], ["write", { path, content: "x" }], ["edit", { path, edits: [{ oldText: "Plan", newText: "x" }] }]);
  for (const text of [found!, grepped!]) expect(text).toContain("free.md");
  for (const text of [found!, grepped!, one!]) {
    expect(text).toContain("the user hid from agents");
    expect(text).not.toContain("Plan.md");
  }
  for (const text of refused) expect(text).toContain("The user hid this from agents");
  expect(words("Plan.md")).toBe("Plan\nhostas in the shade");

  await ask("look", [id]);
  expect((await said(["read", { path }]))[0]).toContain("hostas in the shade");
});

test("a file in the folder becomes a box where it is, and removing the box leaves it", async () => {
  writeFileSync(join(root, "Ideas.md"), "# Ideas\nferns");
  const png = new Uint8Array(40);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  writeFileSync(join(root, "photo.png"), png);
  writeFileSync(join(root, "x.zip"), new Uint8Array([80, 75, 0, 1]));
  writeFileSync(join(root, "credentials.json"), "{}");
  expect(p.project.others()).toEqual(["Ideas.md", "photo.png", "x.zip"]);
  const [ideas, photo, zip] = [await add({ kind: "file", from: "Ideas.md" }), await add({ kind: "file", from: "photo.png" }), await add({ kind: "file", from: "x.zip" })];
  expect([item(ideas), item(photo), item(zip)]).toMatchObject([{ kind: "note", title: "Ideas", path: "Ideas.md" }, { kind: "image", title: "photo.png", gives: "all" }, { kind: "file", gives: "name" }]);
  expect([p.project.others(), existsSync(box)]).toEqual([[], false]);
  for (const from of ["../x", ".env", "credentials.json", "Ideas.md", "nothing"]) await expect(add({ kind: "file", from })).rejects.toThrow(UserError);

  await p.project.editItem(ideas, "# Other\nferns");
  await later(() => p.project.checkFiles());
  await p.project.setPlace("expanded", async () => {});
  await p.project.setPlace("contained", async () => {});
  expect([item(ideas).path, readFileSync(join(root, "Ideas.md"), "utf8")]).toEqual(["Ideas.md", "# Other\nferns"]);
  await p.project.removeItem(ideas, true);
  expect(existsSync(join(root, "Ideas.md"))).toBe(true);
  await p.project.removeItem(ideas, false);
  expect([item(ideas).path, item(ideas).problem]).toEqual(["Ideas.md", undefined]);
  rmSync(join(root, "Ideas.md"));
  await p.project.checkFiles();
  await p.project.recoverItem(ideas);
  expect(readFileSync(join(root, "Ideas.md"), "utf8")).toBe("# Other\nferns");
});

test("a Markdown file that is dropped becomes a note, and keeps the name it came with", async () => {
  const id = await file("# Things at home\r\n\r\n- Pillow\r\n", "Catalogue.md");
  expect(item(id)).toMatchObject({ kind: "note", title: "Things at home", text: "# Things at home\n\n- Pillow\n", path: "Catalogue.md" });
  await p.project.editItem(id, "# Other words\n", item(id).stamp);
  expect(words("Catalogue.md")).toBe("# Other words\n");
  await restart();
  expect(item(id)).toMatchObject({ kind: "note", title: "Other words", path: "Catalogue.md" });
  // Not words after all, or not Markdown: a file as before.
  expect(item(await file(new Uint8Array([0, 1, 2]), "odd.md"))).toMatchObject({ kind: "file", gives: "name" });
  expect(item(await file("plain", "a.txt"))).toMatchObject({ kind: "file", title: "a.txt" });
});
