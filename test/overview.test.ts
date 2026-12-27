import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { folders, openProject } from "./helpers.ts";

let base: string;
let p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});

const start = async (question: string, from?: string, quote?: string) => {
  const id = crypto.randomUUID();
  await p.project.branch({ id, from, quote, questionId: crypto.randomUUID(), question }, p.fake.model);
  await p.until("the end", () => p.view(id).exchanges[0]?.closed);
  return id;
};
const note = async (text: string) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text });
  return id;
};
const call = async (name: string, args: Record<string, unknown> = {}) => {
  await p.do([name, args]);
  await p.ended();
  return p.tools()[0]!;
};

test("an agent sees the whole canvas, without asking and without private or removed things", async () => {
  await p.ask("Which plants?");
  const first = await p.ended();
  const shade = await start("What about shade?", first.id, "plants");
  const plan = await note("Garden plan\nBuy ferns in May");
  const secret = await note("Hidden thoughts");
  const gone = await note("Thrown away");
  const quiet = await start("Private talk");
  await p.project.setPrivate(secret, true);
  await p.project.setPrivate(quiet, true);
  await p.project.removeItem(gone, true);

  const seen = await call("canvas");
  expect(seen).toMatchObject({ state: "done", subject: "the whole canvas" });
  for (const words of [`${p.id.slice(0, 8)} "Which plants?" · this conversation`, `  - ${shade.slice(0, 8)} "What about shade?" · branched after question 1 about "plants"`, `${plan.slice(0, 8)} note "Garden plan"`, "2 more are private"]) expect(seen.output).toContain(words);
  for (const words of ["Hidden", "Thrown", "Private talk"]) expect(seen.output).not.toContain(words);

  expect((await call("canvas", { search: "FERNS" })).output).toContain(plan.slice(0, 8));
  expect((await call("canvas", { search: "Hidden" })).output).toContain("Nothing on the canvas");

  const opened = await call("canvas_open", { id: shade.slice(0, 8) });
  expect(opened.box).toEqual({ id: shade, title: "What about shade?" });
  expect(opened.output).toContain("Question 1 (answered):\nWhat about shade?");
  for (const id of [secret, quiet, gone, "ffff0000", ""]) expect((await call("canvas_open", { id: id.slice(0, 8) })).state).toBe("failed");

  // Private things and what was read are there after a restart too.
  await p.project.close();
  p = await openProject(base);
  expect(p.map().items.find((item) => item.id === secret)!.private).toBe(true);
  expect(p.view(quiet).conversation.private).toBe(true);
});

test("what another conversation's commands printed is not passed on, and long notes come in parts", async () => {
  const other = crypto.randomUUID();
  await p.project.branch({ id: other, questionId: "q", question: 'DO [["bash",{"command":"echo pa$((1+1))ss"}]]' }, p.fake.model);
  const ask = await p.until("a question", () => p.view(other).exchanges[0]?.parts.flatMap((part) => (part.type === "tool" && part.ask ? [part.ask] : []))[0]);
  await p.project.decide(other, ask.action, ask.key, true, false);
  await p.until("the end", () => p.view(other).exchanges[0]?.closed);
  const seen = await call("canvas_open", { id: other.slice(0, 8) });
  expect(seen.output).toContain("Actions: bash echo pa$((1+1))ss (done)");

  const long = await note(`${"x".repeat(35_000)}END`);
  expect((await call("canvas_open", { id: long.slice(0, 8) })).output).toContain("Go on with from: 30000");
  expect((await call("canvas_open", { id: long.slice(0, 8), from: 30_000 })).output).toEndWith("xEND");
});

test("a private note can be read by the conversation it was given to, until it changes", async () => {
  const secret = await note("quiet words");
  await p.project.setPrivate(secret, true);
  expect((await call("canvas_open", { id: secret.slice(0, 8) })).state).toBe("failed");
  await p.project.ask(p.id, crypto.randomUUID(), "use this", [secret]);
  await p.ended();
  expect((await call("canvas_open", { id: secret.slice(0, 8) })).output).toContain("quiet words");
  await p.project.editItem(secret, "something new");
  expect((await call("canvas_open", { id: secret.slice(0, 8) })).state).toBe("failed");
});

test("an agent is told what stands in each frame, and nothing of what is hidden there", async () => {
  await p.ask("Which plants?");
  await p.ended();
  const tab = p.map().tabs[0]!.id;
  const [fern, moss, secret, far] = [await note("Fern"), await note("Moss"), await note("Orchid surprise"), await note("Far away")];
  // Moss has no height, and its place alone says that it is inside.
  await p.project.setLayout([
    { id: fern, x: 20, y: 20, w: 200, h: 100 }, { id: moss, x: 260, y: 20 }, { id: secret, x: 20, y: 200, w: 200, h: 100 }, { id: far, x: 3000, y: 20, w: 200, h: 100 }, { id: p.id, x: 5000, y: 0 },
  ], "page");
  const put = async (id: string, title: string, at: object, more: object = {}) => {
    await p.project.setFrame({ id, tab, title, removed: false, ...more });
    await p.project.setLayout([{ id, ...at }], "page");
  };
  await put("shade", "Likes shade", { x: 0, y: 0, w: 700, h: 700 }, { colour: "green" });
  await put("inner", "Buy first", { x: 0, y: 0, w: 240, h: 150 });
  await put("empty", "Later", { x: 0, y: 5000, w: 240, h: 150 });
  await put("gone", "Thrown away", { x: 0, y: 0, w: 700, h: 700 }, { removed: true });
  await p.project.setPrivate(secret, true);
  await p.project.setColour(fern, "yellow");
  await p.project.setColour(secret, "violet");

  const { output } = await call("canvas");
  const id = (one: string) => one.slice(0, 8);
  for (const words of [`* "Likes shade" · coloured green · ${id(fern)}, ${id(moss)}\n`, `* "Buy first" · ${id(fern)}\n`, '* "Later" · no listed boxes', `note "Fern" · coloured yellow`]) expect(output).toContain(words);
  for (const words of ["Thrown", "Orchid", id(secret), "violet"]) expect(output).not.toContain(words);
  expect((await call("canvas_open", { id: id(fern) })).output).toContain('(In the frame "Likes shade" and the frame "Buy first".)');
  expect((await call("canvas_open", { id: id(far) })).output).not.toContain("In the frame");
  const tree = await p.project.pickup(tab, { all: true });
  expect(tree).toContain(`* "Likes shade" [coloured green]: ${id(fern)}, ${id(moss)}\n`);
  expect(tree).not.toContain(id(secret));
});

test("an agent reads a column in its order, without what is hidden in it", async () => {
  await p.ask("Which plants?");
  await p.ended();
  const tab = p.map().tabs[0]!.id;
  const [fern, moss, secret] = [await note("Fern"), await note("Moss"), await note("Orchid surprise")];
  await p.project.setPrivate(secret, true);
  // Their own places say something else, and mean nothing.
  await p.project.setLayout([{ id: fern, x: 0, y: 0 }, { id: moss, x: 4000, y: 4000 }], "page");
  await p.project.setFrame({ id: "todo", tab, title: "Buy", removed: false, boxes: [moss, secret, fern] });
  await p.project.setLayout([{ id: "todo", x: 1000, y: 1000, w: 288, h: 96 }], "page");
  const id = (one: string) => one.slice(0, 8);
  const { output } = await call("canvas");
  expect(output).toContain(`* "Buy" · column, in this order · ${id(moss)}, ${id(fern)}\n`);
  expect(output).not.toContain(id(secret));
  expect((await call("canvas_open", { id: id(fern) })).output).toContain('(In the column "Buy".)');
  const board = await p.project.board(tab, {});
  const at = (one: string) => board.boxes.find((box) => box.id === one)!;
  expect(board.frames[0]).toMatchObject({ id: "todo", column: true, x: 1000, y: 1000, w: 288 });
  expect(at(moss)).toMatchObject({ x: 1012, y: 1012, w: 264, frame: "todo", guessed: true });
  expect(at(fern).y).toBeGreaterThan(at(moss).y);
});
