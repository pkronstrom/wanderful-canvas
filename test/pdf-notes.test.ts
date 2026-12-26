import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { both, changed, noteOf, type PdfNote, readNotes, writeNotes } from "../src/pdf-notes.ts";
import { Project } from "../src/runs.ts";
import { folders, openProject } from "./helpers.ts";

const comment = (id: string, text = "Why?", page = 1): PdfNote => ({ id, kind: "comment", page, x: 10, y: 20, text });
const mark: PdfNote = { id: "m", kind: "highlight", page: 2, colour: "#ffd400", quote: "hosta", from: 4, rects: [[1, 2, 30, 12]] };

test("a change touches only its own notes, and what we do not know stays in the file", () => {
  const first = writeNotes(undefined, "Report.pdf", { put: [comment("a"), mark], pdf: "abc" });
  expect(readNotes(first)).toEqual({ pdf: "abc", notes: [comment("a"), mark] });
  const others = JSON.parse(first);
  others.owner = "somebody";
  others.notes[0].seen = true;
  others.notes.push({ id: "z", kind: "stamp", page: 1 }, "odd");
  const next = writeNotes(JSON.stringify(others), "Report.pdf", { put: [comment("a", "Now?"), comment("b")], drop: ["m"] });
  const read = JSON.parse(next);
  expect([read.owner, read.pdf, read.notes.length, read.notes[0]]).toEqual(["somebody", "abc", 4, { seen: true, ...comment("a", "Now?") }]);
  expect(readNotes(next).notes).toEqual([comment("a", "Now?"), comment("b")]);
  // Words that were taken off are not left in the file.
  const { text: _, ...bare } = { ...mark, text: "x" };
  expect(readNotes(writeNotes(writeNotes(undefined, "a", { put: [{ ...mark, text: "x" }] }), "a", { put: [bare] })).notes).toEqual([mark]);
});

test("a file that is not ours to understand is never written over, and only right notes are taken", () => {
  for (const text of ["", "{", "[]", '{"notes":3}']) expect(() => writeNotes(text, "a", { put: [mark] })).toThrow("cannot be read");
  expect(() => writeNotes(undefined, "a", { put: [{ ...mark, colour: "url(x)" }] })).toThrow("cannot be saved");
  for (const wrong of [null, "a", { ...mark, page: 0 }, { ...mark, rects: [[1, 2, 3]] }, { ...mark, id: "a b" }, { ...comment("a"), x: "1" }, { id: "d", page: 1, kind: "drawing", colour: "#000000", size: 1, points: [[1, 2, Infinity]] }]) expect(noteOf(wrong)).toBeUndefined();
});

test("changes made one after the other are one, and the later one wins", () => {
  const one = both({ put: [comment("a"), comment("b")], drop: ["c"] }, { put: [comment("c")], drop: ["a"] });
  expect(changed([comment("a"), comment("c", "old")], one).map((note) => [note.id, note.text])).toEqual([["c", "Why?"], ["b", "Why?"]]);
});

let base: string, root: string;
let p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => { ({ base, root } = folders()); p = await openProject(base); });
afterEach(async () => { await p.project.close(); rmSync(base, { recursive: true, force: true }); });
const pdf = async () => {
  await p.project.addItem({ id: "f", kind: "file", name: "Report.pdf", file: { ...p.project.addFile(new TextEncoder().encode("%PDF-1.4\nnot much of one")), mime: "application/pdf" } });
  return join(root, ".wanderful", p.map().items[0]!.path!);
};
const item = () => p.map().items[0]!;

test("the notes on a PDF stand in a file beside it, and what another program writes there arrives", async () => {
  const path = await pdf();
  const before = readFileSync(path);
  expect([await p.project.pdfNotes("f"), item().layer]).toEqual([{ notes: [] }, undefined]);
  const { hash } = await p.project.setPdfNotes("f", { put: [mark] });
  expect([item().layer, readFileSync(path).equals(before)]).toEqual([hash, true]);
  const theirs = JSON.parse(readFileSync(`${path}.notes.json`, "utf8"));
  theirs.notes.push(comment("t"));
  writeFileSync(`${path}.notes.json`, JSON.stringify(theirs));
  await p.project.checkFiles();
  expect(item().layer).not.toBe(hash);
  // Made on a page that did not know of theirs yet.
  await p.project.setPdfNotes("f", { put: [comment("a")] });
  expect((await p.project.pdfNotes("f")).notes.map((one) => one.id)).toEqual(["m", "t", "a"]);
  await p.project.close();
  p = await openProject(base);
  expect(item().layer).toBe((await p.project.pdfNotes("f")).hash!);
});

test("the notes go with their PDF: renamed elsewhere, to the bin, back, and to the Trash", async () => {
  let path = await pdf();
  await p.project.setPdfNotes("f", { put: [mark] });
  const moved = join(dirname(path), "sub/Other.pdf");
  mkdirSync(dirname(moved));
  renameSync(path, moved);
  await p.project.checkFiles();
  expect([existsSync(`${moved}.notes.json`), existsSync(`${path}.notes.json`), item().layer !== undefined]).toEqual([true, false, true]);
  await p.project.removeItem("f", true);
  expect(readdirSync(dirname(moved))).toEqual([]);
  await expect(p.project.setPdfNotes("f", { put: [mark] })).rejects.toThrow("not a PDF on the canvas");
  await p.project.removeItem("f", false);
  path = join(root, ".wanderful", item().path!);
  expect([existsSync(`${path}.notes.json`), (await p.project.pdfNotes("f")).notes.length]).toEqual([true, 1]);
  const gone: string[] = [];
  const trash = Project.trash;
  Project.trash = async (one) => { gone.push(one); rmSync(one); };
  try {
    await p.project.trashItem("f");
  } finally {
    Project.trash = trash;
  }
  expect(gone.map((one) => one.split("/").at(-1))).toEqual(["Other.pdf", "Other.pdf.notes.json"]);
});

test("moving the canvas takes the notes along, and they are not offered as a file of the project", async () => {
  await pdf();
  await p.project.setPdfNotes("f", { put: [mark] });
  writeFileSync(join(root, "Else.pdf.notes.json"), "{}");
  await p.project.setPlace("expanded", async () => {});
  expect([(await p.project.pdfNotes("f")).notes.length, p.project.others()]).toEqual([1, []]);
});
