import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { folders, openProject, pdf } from "./helpers.ts";

const OTHER = "other-canvas";
let base: string, root: string, box: string, first: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base, root } = folders());
  box = join(root, ".wanderful");
  p = await openProject(base);
  first = p.map().tabs[0]!.id;
  await p.project.addTab(OTHER, "Other");
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const item = (id: string) => p.map().items.find((one) => one.id === id)!;
const words = (path: string) => readFileSync(join(box, path), "utf8");
const again = async () => { await p.project.close(); p = await openProject(base); };
const addPdf = (id: string) => p.project.addItem({ id, kind: "file", name: "Paper.pdf", file: { ...p.project.addFile(pdf("Hello")), mime: "application/pdf" } });
const mark = (id: string, on: string) => ({ id, tab: first, on, look: { kind: "pin" as const, x: 1, y: 2, text: "Look", colour: "#ff0000", size: 14 }, removed: false });

test("a moved note takes its file along, and moving it back brings all of it back", async () => {
  await p.project.addItem({ id: "n", kind: "note", text: "# Plan\n\nwords", attach: p.id });
  await p.project.setMarks([mark("m", "n")]);
  const nodes = [{ id: "n", x: 48, y: 24 }];
  const { cut, stayed } = await p.project.moveBoxes({ items: ["n"], to: OTHER, nodes, by: "page" });
  expect([cut, stayed]).toEqual([[["n", p.id]], []]);
  expect(item("n")).toMatchObject({ tab: OTHER, attached: [], path: "Other/Plan.md", version: 1 });
  expect([existsSync(join(box, "Plan.md")), words("Other/Plan.md")]).toEqual([false, "# Plan\n\nwords"]);
  expect(p.map().marks[0]).toMatchObject({ id: "m", tab: OTHER });
  expect(p.map().layout.find((one) => one.id === "n")).toMatchObject({ x: 48, y: 24 });
  await again();
  expect(item("n")).toMatchObject({ tab: OTHER, attached: [], path: "Other/Plan.md" });
  expect(p.map().marks[0]).toMatchObject({ tab: OTHER });
  await p.project.moveBoxes({ items: ["n"], to: first, attach: cut });
  expect(item("n")).toMatchObject({ tab: first, attached: [p.id], path: "Plan.md" });
  expect(words("Plan.md")).toBe("# Plan\n\nwords");
});

test("a moved PDF takes its notes along, and never lands on a file that is there", async () => {
  await addPdf("a");
  await p.project.setPdfNotes("a", { put: [{ id: "c", page: 1, kind: "comment", x: 1, y: 2, text: "Check" }] });
  await p.project.addItem({ id: "n", tab: OTHER, kind: "note", text: "one" }); // makes its folder
  mkdirSync(join(box, "Other/files"));
  writeFileSync(join(box, "Other/files/Paper.pdf"), "mine");
  await p.project.moveBoxes({ items: ["a"], to: OTHER });
  const { path } = item("a");
  expect(path).toStartWith("Other/files/Paper");
  expect(path).not.toBe("Other/files/Paper.pdf");
  expect(words("Other/files/Paper.pdf")).toBe("mine");
  expect((await p.project.pdfNotes("a")).notes.map((one) => one.text)).toEqual(["Check"]);
  expect([existsSync(join(box, "files/Paper.pdf")), existsSync(join(box, "files/Paper.pdf.notes.json"))]).toEqual([false, false]);
});

test("a file of the project stays where it is, and so does one that the user put in a folder of their own", async () => {
  writeFileSync(join(root, "data.csv"), "a,b");
  await p.project.addItem({ id: "f", kind: "file", from: "data.csv" });
  await p.project.addItem({ id: "n", kind: "note", text: "# Mine" });
  mkdirSync(join(box, "keep"));
  renameSync(join(box, "Mine.md"), join(box, "keep/Mine.md"));
  for (let i = 0; i < 3; i++) await p.project.checkFiles();
  expect(item("n").path).toBe("keep/Mine.md");
  await p.project.moveBoxes({ items: ["f", "n"], to: OTHER });
  expect([item("f"), item("n")]).toMatchObject([{ tab: OTHER, path: "data.csv" }, { tab: OTHER, path: "keep/Mine.md" }]);
  expect(existsSync(join(root, "data.csv"))).toBe(true);
});

test("words that another program wrote just before are moved too", async () => {
  await p.project.addItem({ id: "n", kind: "note", text: "# Plan" });
  writeFileSync(join(box, "Plan.md"), "# Plan\n\nnew words");
  await p.project.moveBoxes({ items: ["n"], to: OTHER });
  expect([item("n").text, words("Other/Plan.md")]).toEqual(["# Plan\n\nnew words", "# Plan\n\nnew words"]);
});

test("a frame goes with its boxes, and nothing moves when one is locked, gone or a conversation, or the canvas was removed", async () => {
  await p.project.addItem({ id: "n", kind: "note", text: "one" });
  await p.project.addItem({ id: "l", kind: "note", text: "two" });
  await p.project.setFrame({ id: "f", tab: first, title: "Open", removed: false });
  await p.project.setLayout([{ id: "l", x: 0, y: 0, locked: true }], "page");
  await expect(p.project.moveBoxes({ items: ["n", "l"], frames: ["f"], to: OTHER })).rejects.toThrow("locked");
  await expect(p.project.moveBoxes({ items: ["n", p.id], to: OTHER })).rejects.toThrow("removed");
  expect([item("n").tab, p.map().frames[0]!.tab]).toEqual([first, first]);
  await p.project.moveBoxes({ items: ["n"], frames: ["f"], to: OTHER });
  expect([item("n").tab, p.map().frames[0]!.tab]).toEqual([OTHER, OTHER]);
  await again();
  expect(p.map().frames[0]!.tab).toBe(OTHER);
  await p.project.conversation(p.fake.model, OTHER);
  await p.project.removeTab(OTHER, true);
  await expect(p.project.moveBoxes({ items: ["l"], to: OTHER })).rejects.toThrow("removed");
});

test("a copy has a file, notes and marks of its own, and is connected to nothing", async () => {
  await p.project.addItem({ id: "n", kind: "note", text: "# Plan", attach: p.id, pin: true });
  await p.project.setColour("n", "blue");
  await p.project.setMarks([mark("m", "n")]);
  await addPdf("a");
  await p.project.setPdfNotes("a", { put: [{ id: "c", page: 1, kind: "comment", x: 1, y: 2, text: "Check" }] });
  await p.project.duplicate({ items: [["n", "n2"], ["a", "a2"]], nodes: [{ id: "n2", x: 24, y: 24 }], by: "page" });
  await p.project.duplicate({ items: [["n", "n2"]] }); // sent twice
  expect(item("n2")).toMatchObject({ tab: first, text: "# Plan", colour: "blue", attached: [], pinned: false, version: 1, own: true });
  expect(item("n2").path).not.toBe(item("n").path);
  expect(p.map().marks.map((one) => one.on).sort()).toEqual(["n", "n2"]);
  await p.project.editItem("n2", "# Plan\n\nother", item("n2").stamp);
  await p.project.setPdfNotes("a2", { drop: ["c"] });
  expect([item("n").text, words("Plan.md")]).toEqual(["# Plan", "# Plan"]);
  expect((await p.project.pdfNotes("a")).notes.length).toBe(1);
  await again();
  expect(item("n2")).toMatchObject({ text: "# Plan\n\nother", colour: "blue" });
  expect((await p.project.pdfNotes("a2")).notes).toEqual([]);
});

test("a copy of a file of the project is kept with the canvas, and none is made of a file that is gone", async () => {
  writeFileSync(join(root, "README.md"), "# Read me");
  writeFileSync(join(root, "data.csv"), "a,b");
  await p.project.addItem({ id: "r", kind: "note", from: "README.md" });
  await p.project.addItem({ id: "d", kind: "file", from: "data.csv" });
  await p.project.duplicate({ items: [["r", "r2"], ["d", "d2"]], to: OTHER });
  expect([item("r2"), item("d2")]).toMatchObject([{ tab: OTHER, path: "Other/README.md", own: true }, { tab: OTHER, path: "Other/files/data.csv", own: true }]);
  rmSync(join(root, "data.csv"));
  for (let i = 0; i < 3; i++) await p.project.checkFiles();
  await expect(p.project.duplicate({ items: [["r", "r3"], ["d", "d3"]] })).rejects.toThrow("gone");
  expect(item("r3")).toBeUndefined();
});

const line = (id: string, from: string, to: string, more: object = {}) => ({ id, tab: first, from, to, label: "", plain: false, removed: false, ...more });
const lines = () => Object.fromEntries(p.map().relations.map((one) => [one.id, one.tab]));
test("a column takes its boxes along in their order, and lines go when both of their ends do", async () => {
  for (const id of ["a", "b", "c", "d"]) await p.project.addItem({ id, kind: "note", text: id });
  await p.project.setFrame({ id: "col", tab: first, title: "Later", removed: false, boxes: ["b", "a"] });
  await p.project.setRelations([line("ab", "a", "b", { label: "before" }), line("col-a", "col", "a"), line("ac", "a", "c"), line("gone", "b", "a", { removed: true }), line("cd", "c", "d")]);
  expect(await p.project.moveBoxes({ items: ["a", "b"], frames: ["col"], to: OTHER })).toEqual({ cut: [], stayed: [], parted: 1 });
  const after = { ab: OTHER, "col-a": OTHER, ac: first, gone: OTHER, cd: first };
  expect(lines()).toEqual(after);
  await again();
  expect(lines()).toEqual(after);
  expect(p.map().frames[0]).toMatchObject({ tab: OTHER, boxes: ["b", "a"] });
  expect((await p.project.board(OTHER, {})).relations).toContainEqual({ from: "a", to: "b", label: "before" });
  // The other end follows later, and then all of it goes back.
  expect((await p.project.moveBoxes({ items: ["c"], to: OTHER })).parted).toBe(1);
  expect(lines()).toMatchObject({ ac: OTHER, cd: first });
  await p.project.moveBoxes({ items: ["a", "b", "c"], frames: ["col"], to: first });
  expect(new Set(Object.values(lines()))).toEqual(new Set([first]));
});

test("copies have the lines between them, and none to what was not copied", async () => {
  for (const id of ["a", "b", "c"]) await p.project.addItem({ id, kind: "note", text: id });
  await p.project.setFrame({ id: "f", tab: first, title: "Later", removed: false });
  await p.project.setRelations([line("ab", "a", "b", { label: "before", plain: true }), line("af", "a", "f"), line("ac", "a", "c"), line("gone", "b", "a", { removed: true })]);
  const copy = { items: [["a", "a2"], ["b", "b2"]] as [string, string][], frames: [["f", "f2"]] as [string, string][], to: OTHER };
  await p.project.duplicate(copy);
  await p.project.duplicate(copy); // sent twice
  await again();
  expect(p.map().relations.slice(4)).toEqual([line(expect.any(String) as never, "a2", "b2", { tab: OTHER, label: "before", plain: true }), line(expect.any(String) as never, "a2", "f2", { tab: OTHER })]);
  expect(new Set(Object.values(lines()).slice(0, 4))).toEqual(new Set([first]));
});

const moves = async (args: Record<string, unknown>) => (await p.do(["canvas_move", args]), await p.ended(), p.tools()[0]!);
test("an agent moves its own box right away, and that of the user after a question", async () => {
  await p.do(["canvas_put", { text: "# Own" }]);
  await p.ended();
  const own = p.tools()[0]!.box!.id;
  expect((await moves({ ids: [own.slice(0, 8)], canvas: OTHER })).state).toBe("done");
  expect(item(own)).toMatchObject({ tab: OTHER, path: "Other/Own.md" });
  expect(await moves({ ids: [own], canvas: OTHER })).toMatchObject({ state: "refused" });
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text: "# Theirs", attach: p.id });
  for (const allow of [false, true]) {
    await p.do(["canvas_move", { ids: [id], canvas: OTHER }]);
    const { ask } = await p.asked();
    expect(ask).toMatchObject({ canAllowAll: false, reason: "Move “Theirs” to the canvas “Other”" });
    await p.project.decide(p.id, ask!.action, ask!.key, allow, false);
    await p.ended();
    expect(item(id).tab).toBe(allow ? OTHER : first);
  }
  expect(p.tools()[0]!.output).toContain("A connection to a conversation was cut");
});

test("an agent copies without a question, and moves nothing that is locked, hidden or to nowhere", async () => {
  const [id, locked, hidden] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  for (const one of [id, locked, hidden]) await p.project.addItem({ id: one, kind: "note", text: `# ${one}` });
  await p.project.setLayout([{ id: locked, x: 0, y: 0, locked: true }], "page");
  await p.project.setPrivate(hidden, true);
  expect((await moves({ ids: [id], canvas: OTHER, copy: true })).state).toBe("done");
  const copy = p.map().items.find((one) => one.tab === OTHER)!;
  expect([copy.madeBy, copy.text, item(id).tab]).toEqual([p.last().id, item(id).text, first]);
  for (const bad of [{ ids: [locked], canvas: OTHER }, { ids: [hidden], canvas: OTHER }, { ids: [hidden], canvas: OTHER, copy: true }, { ids: [id], canvas: "nowhere-at-all" }]) expect((await moves(bad)).state).toBe("refused");
  expect((await moves({ ids: [locked], canvas: OTHER, copy: true })).state).toBe("done");
  expect(p.map().items.filter((one) => one.tab === OTHER).length).toBe(2);
});
