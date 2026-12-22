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
