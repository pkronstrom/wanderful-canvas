import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { folders, openProject } from "./helpers.ts";

let base: string, box: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  const made = folders();
  base = made.base;
  box = join(made.root, ".wanderful");
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const LONG = Array.from({ length: 20 }, (_, at) => `Line ${at} of the plan, which has some words in it.`);
const PLAN = ["# Plan", ...LONG].join("\n");
const run = async (name: string, args: Record<string, unknown>) => {
  await p.do([name, args]);
  await p.ended();
  return p.last().parts.find((part) => part.type === "tool")!;
};
const put = (args: Record<string, unknown>) => run("canvas_put", args);
const item = (id: string) => p.map().items.find((one) => one.id === id)!;
const edit = (id: string, from: string, to: string) => p.project.editItem(id, item(id).text.replace(from, to), item(id).stamp);

test("the agent that made a note hears which lines the user changed, once, also after a restart", async () => {
  const id = (await put({ text: PLAN })).box!.id;
  await p.ask("Hello");
  await p.ended();
  expect(p.last().used).toBeUndefined();
  await edit(id, "Line 3 of", "Line three of");
  await edit(id, "Line three of", "Line THREE of"); // still only what it is now
  await p.project.close();
  p = await openProject(base);
  await p.ask("And now?");
  await p.ended();
  expect(p.last().used?.map((one) => one.id)).toEqual([id]);
  const said = p.answer()!.split(" | ").at(-1)!;
  expect(said).toContain("- Line 3 of the plan");
  expect(said).toContain("+ Line THREE of the plan");
  expect(said).not.toContain("+ Line three");
  expect(said).not.toContain("Line 9 of");
  expect(item(id).attached).toEqual([]);
  await p.ask("Again");
  await p.ended();
  expect(p.last().used).toBeUndefined();
});

test("a branch hears of it too, and a conversation that never saw the note hears nothing", async () => {
  const id = (await put({ text: PLAN })).box!.id;
  const from = p.last().id;
  await edit(id, "Line 3 of", "Line three of");
  await p.project.branch({ id: "branch", from, questionId: "b1", question: "Go on" });
  await p.project.branch({ id: "other", questionId: "o1", question: "Something else" });
  const ended = (one: string) => p.until(one, () => p.map().exchanges.find((exchange) => exchange.id === one && exchange.closed));
  expect((await ended("b1")).used?.map((one) => one.id)).toEqual([id]);
  const other = await ended("o1");
  expect([other.used, other.told]).toEqual([undefined, undefined]);
});

test("everybody hears that a pinned note changed, but not its words", async () => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text: PLAN, pin: true });
  await p.ask("Hello");
  await p.ended();
  expect(p.last().told).toMatchObject([{ id, version: 1 }]);
  await edit(id, "Line 3 of", "Line three of");
  await p.ask("And now?");
  await p.ended();
  expect(p.last().told).toMatchObject([{ id, changed: true }]);
  expect(p.answer()).not.toContain("Line three");
  await p.ask("Again");
  await p.ended();
  expect(p.last().told).toBeUndefined();
});

test("an agent changes a passage while the user changed another, and both are kept", async () => {
  const id = (await put({ text: PLAN })).box!.id;
  await edit(id, "Line 3 of", "Line three of");
  const done = await put({ id, replace: [{ old: "Line 9 of", new: "Line nine of" }] });
  expect(done.state).toBe("done");
  expect(item(id).text).toBe(PLAN.replace("Line 3 of", "Line three of").replace("Line 9 of", "Line nine of"));
  for (const [old, why] of [["Line 3 of", "not in the note"], ["Line", "more than once"], ["", "not in the note"]]) {
    const refused = await put({ id, replace: [{ old, new: "x" }] });
    expect([refused.state, refused.output.includes(why!)]).toEqual(["refused", true]);
  }
});

test("a whole new text only brings what the agent changed, and never replaces the user's lines", async () => {
  const id = (await put({ text: PLAN })).box!.id;
  await edit(id, "Line 3 of", "Line three of");
  // The question of this call tells it the change, so it writes from before that: as a stopped answer would.
  const inside = p.project as unknown as { boxChange(me: string, wanted: object): Promise<{ after?: string; refuse?: string }>; };
  expect((await inside.boxChange(p.id, { id, text: PLAN.replace("Line 9 of", "Line nine of") })).after).toBe(item(id).text.replace("Line 9 of", "Line nine of"));
  expect((await inside.boxChange(p.id, { id, text: PLAN.replace("Line 3 of", "Line tres of") })).refuse).toContain("not the text you last saw");
});

test("an agent keeps going on its own note, and on one that another program changed just now", async () => {
  const id = (await put({ text: PLAN })).box!.id;
  for (const at of [1, 2]) expect((await put({ id, replace: [{ old: `Line ${at} of`, new: `Line no. ${at} of` }] })).state).toBe("done");
  expect(p.last().used).toBeUndefined(); // its own changes are no news
  writeFileSync(join(box, item(id).path!), item(id).text.replace("Line 7 of", "Line seven of"));
  expect((await put({ id, replace: [{ old: "Line 9 of", new: "Line nine of" }] })).state).toBe("done");
  for (const words of ["Line seven of", "Line nine of", "Line no. 2 of"]) expect(item(id).text).toContain(words);
});

test("what the user hides is no longer told to the agent that made it", async () => {
  const id = (await put({ text: PLAN })).box!.id;
  await p.project.setPrivate(id, true);
  await edit(id, "Line 3 of", "Line three of");
  await p.ask("And now?");
  await p.ended();
  expect(p.last().used).toBeUndefined();
});

type Inside = {
  exchanges: Map<string, { used: { sent: string }[] }[]>;
  boxChange(me: string, wanted: object): Promise<{ after?: string; whole?: boolean; refuse?: string }>;
  look(id: number, what: object): Promise<{ text: string; part?: { end: number } }>;
  conversations: Map<string, { engineId: number }>;
  engine: { shortened(id: number): Promise<number>; conversations: Map<number, { compact(words: undefined, context: unknown): Promise<unknown> }> };
};
const inside = () => p.project as unknown as Inside;

test("an agent has read a note only as far as its tool really gave it", async () => {
  for (const line of ["ab", "\u6f22\u5b57".repeat(20)]) {
    const text = Array.from({ length: 4000 }, (_, at) => `${line} ${at}`).join("\n").slice(0, 55_000);
    const id = crypto.randomUUID();
    await p.project.addItem({ id, kind: "note", text });
    let from = 0, pages = 0;
    for (; from < text.length; pages++) {
      expect((await inside().boxChange(p.id, { id, text: "x" })).refuse).toBeDefined();
      const part = await run("canvas_open", { id, from });
      const next = /Go on with from: (\d+)/.exec(part.output)?.[1];
      const end = next ? Number(next) : text.length;
      expect(part.output).toContain(text.slice(from, end));
      from = end;
    }
    expect(pages).toBeGreaterThan(1);
    expect((await inside().boxChange(p.id, { id, text: "x" })).whole).toBe(true);
  }
});

test("a note that is opened while the user saves counts as what the agent was given", async () => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text: PLAN });
  await p.ask("LONG");
  const me = inside().conversations.get(p.id)!.engineId;
  const [, seen] = await Promise.all([edit(id, "Line 3 of", "Line three of"), inside().look(me, { open: id })]);
  const [again] = await Promise.all([inside().look(me, { open: id }), edit(id, "Line 5 of", "Line five of")]);
  expect([seen.text.includes("Line three"), again.text.includes("Line five")]).toEqual([true, false]);
  expect((await inside().boxChange(p.id, { id, text: again.text.split("\n\n").slice(1).join("\n\n").replace("Line 9 of", "Line nine of") })).after).toContain("Line five of");
  await p.ended();
});

test("after the engine shortened a conversation, its agent gets the whole note again", async () => {
  await p.project.close();
  p = await openProject(base, 5e7);
  const id = (await put({ text: PLAN })).box!.id;
  for (let at = 0; at < 4; at++) {
    await p.ask(`LONG ${at}${" blah".repeat(6000)}`);
    await p.ended();
  }
  await inside().engine.conversations.get(inside().conversations.get(p.id)!.engineId)!.compact(undefined, BACKGROUND_CONTEXT);
  const { engine, conversations } = inside();
  for (let tries = 0; !(await engine.shortened(conversations.get(p.id)!.engineId)); tries++) {
    if (tries > 200) throw new Error("It was not shortened.");
    await Bun.sleep(20);
  }
  expect((await inside().boxChange(p.id, { id, text: "# New" })).refuse).toBeDefined();
  await edit(id, "Line 3 of", "Line three of");
  await p.ask("LONG And now?");
  await p.ended();
  expect(inside().exchanges.get(p.id)!.at(-1)!.used[0]!.sent).toContain("Line 15 of the plan");
  expect((await inside().boxChange(p.id, { id, text: "# New" })).whole).toBe(true);
  await p.ask("LONG Again");
  await p.ended();
  expect(p.last().used).toBeUndefined();
}, 20_000);

test("a hidden branch does not hear what the user hid from the conversation it came from", async () => {
  const id = (await put({ text: PLAN })).box!.id;
  await p.project.branch({ id: "branch", from: p.last().id, questionId: "b1", question: "Go on" });
  const ended = (one: string) => p.until(one, () => p.map().exchanges.find((exchange) => exchange.id === one && exchange.closed));
  await ended("b1");
  await p.project.setPrivate("branch", true);
  await p.project.setPrivate(id, true);
  await edit(id, "Line 3 of", "SECRET of");
  await p.project.ask("branch", "b2", "And now?");
  expect((await ended("b2")).used).toBeUndefined();
});

test("the agent hears of changes in a document of the project that it put up, and nothing when they were undone", async () => {
  writeFileSync(join(base, "project/plan.md"), PLAN);
  const id = (await put({ path: "plan.md" })).box!.id;
  await p.ask("Hello");
  await p.ended();
  expect(p.last().used).toBeUndefined();
  await edit(id, "Line 3 of", "Line three of");
  await p.ask("And now?");
  await p.ended();
  expect(p.last().used?.map((one) => one.id)).toEqual([id]);
  await edit(id, "Line 5 of", "Line five of");
  await edit(id, "Line five of", "Line 5 of");
  await p.ask("And now?");
  await p.ended();
  expect(p.last().used).toBeUndefined();
});
