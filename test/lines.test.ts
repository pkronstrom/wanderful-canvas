import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { folders, openProject } from "./helpers.ts";

let base: string, p: Awaited<ReturnType<typeof openProject>>, tab: string;
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
  tab = p.map().tabs[0]!.id;
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
type Tool = { state: string; output: string; ask?: { reason: string; canAllowAll: boolean; action: string; key: string }; change?: unknown };
const tool = () => p.last().parts.find((part) => part.type === "tool") as Tool;
const call = async (name: string, args: Record<string, unknown>) => (await p.do([name, args]), await p.ended(), tool());
const note = async (text: string, on = tab) => { const id = crypto.randomUUID(); await p.project.addItem({ id, tab: on, kind: "note", text }); return id; };
const line = (id: string, from: string, to: string, more: object = {}) => ({ id, tab, from, to, label: "", plain: false, removed: false, ...more });
const lines = () => p.map().relations;
const short = (id: string) => id.slice(0, 8);

test("a line keeps its ends, its words and its direction after a restart", async () => {
  const [a, b] = [await note("A"), await note("B")];
  await p.project.setFrame({ id: "f", tab, title: "Later", removed: false });
  await p.project.setRelations([line("one", a, b, { label: "  goes \n against " }), line("two", b, "f", { plain: true })]);
  await p.project.setRelations([line("one", b, a, { label: "backs" })]);
  await p.project.close();
  p = await openProject(base);
  expect(lines()).toEqual([line("one", b, a, { label: "backs" }), line("two", b, "f", { plain: true })]);
  // The box is gone and comes back, and the line with it.
  await p.project.removeItem(a, true);
  expect((await p.project.board(tab, {})).relations).toEqual(undefined);
  await p.project.removeItem(a, false);
  await p.project.setLayout([{ id: "f", x: 2000, y: 0, w: 300, h: 300 }], "page");
  expect((await p.project.board(tab, {})).relations).toEqual([{ from: b, to: a, label: "backs" }, { from: b, to: "f", plain: true }]);
});

test("a line is between two things on one canvas, and of several all are drawn or none", async () => {
  await p.project.addTab("other", "Other");
  const [a, b, far] = [await note("A"), await note("B"), await note("C", "other")];
  for (const bad of [line("x", a, a), line("x", a, far), line("x", a, "nobody"), line("x", a, b, { tab: "nowhere" })]) await expect(p.project.setRelations([line("good", a, b), bad])).rejects.toThrow();
  expect(lines()).toEqual([]);
  expect(p.map().items.every((one) => !one.attached.length)).toBe(true);
});

test("an agent draws lines, reads them, and takes its own away without a question", async () => {
  const [a, b] = [await note("Fern"), await note("Moss")];
  expect((await call("canvas_line", { lines: [{ from: short(a), to: short(b), label: "needs less light" }, { from: b, to: p.id, plain: true }] })).state).toBe("done");
  expect(lines()).toMatchObject([{ from: a, to: b, label: "needs less light", madeBy: p.last().id }, { from: b, to: p.id, plain: true }]);
  // It gives nothing to the conversation.
  expect(p.map().items.find((one) => one.id === b)!.attached).toEqual([]);
  const [one] = lines();
  expect((await call("canvas", {})).output).toContain(`* ${short(one!.id)} · ${short(a)} → ${short(b)}: "needs less light"\n`);
  expect((await call("canvas_open", { id: short(b) })).output).toContain(`(Lines: ${short(a)} "Fern" → this: "needs less light"; this — `);
  expect((await call("canvas_line", { lines: [{ from: a, to: b }] })).output).toContain("already");
  expect((await call("canvas_line", { remove: [short(one!.id)], lines: [{ from: a, to: b, label: "likes shade" }] })).state).toBe("done");
  expect(lines().filter((one) => !one.removed).map((one) => one.label).sort()).toEqual(["", "likes shade"]);
});

test("for a line of the user's, or one that they changed, an agent has to ask", async () => {
  const [a, b] = [await note("Fern"), await note("Moss")];
  await call("canvas_line", { lines: [{ from: a, to: b, label: "mine" }] });
  await p.project.setRelations([{ ...lines()[0]!, label: "theirs now" }]);
  const { id } = lines()[0]!;
  for (const yes of [false, true]) {
    await p.do(["canvas_line", { remove: [short(id)] }]);
    await p.until("the question", () => tool()?.ask);
    expect(tool()).toMatchObject({ ask: { reason: "Remove a line from the canvas", canAllowAll: false }, change: [{ after: "Fern → Moss: theirs now" }] });
    await p.project.decide(p.id, tool().ask!.action, tool().ask!.key, yes, false);
    await p.ended();
    expect(lines()[0]!.removed).toBe(yes);
  }
});

test("an agent hears nothing of a line to a hidden box, and cannot draw or remove one", async () => {
  const [a, secret] = [await note("Fern"), await note("Orchid")];
  await p.project.setPrivate(secret, true);
  await p.project.setRelations([line("abcd1234", a, secret, { label: "surprise" })]);
  for (const [name, args] of [["canvas", {}], ["canvas_open", { id: a }], ["canvas_line", { remove: ["abcd1234"] }], ["canvas_line", { lines: [{ from: a, to: secret }] }]] as const) {
    const { output } = await call(name, args);
    expect([name, /surprise|Orchid|abcd1234 ·/.test(output)]).toEqual([name, false]);
  }
  expect(await p.project.pickup(tab, { all: true })).not.toContain("surprise");
  expect(lines()).toMatchObject([{ id: "abcd1234", removed: false }]);
});

test("a line whose box went to another canvas is not told of", async () => {
  await p.project.addTab("other", "Other");
  const [a, b] = [await note("Fern"), await note("Moss")];
  await p.project.setRelations([line("abcd1234", a, b, { label: "surprise" })]);
  await p.project.moveBoxes({ items: [b], to: "other" });
  expect((await call("canvas", {})).output).not.toContain("surprise");
  expect((await p.project.board(tab, {})).relations).toBeUndefined();
});
