import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { pathOf } from "../src/path.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string;
let p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base, root } = folders());
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});

const answer = (of: string) => p.view(of).exchanges.at(-1)?.parts.findLast((part) => part.type === "text")?.text;
const done = (of: string) => p.until(`the end of ${of}`, () => p.view(of).exchanges.at(-1)?.closed && p.view(of).exchanges.at(-1));
const ask = async (question: string, of = p.id) => {
  await p.project.ask(of, crypto.randomUUID(), question);
  return done(of);
};
const branch = async (from: string | undefined, question: string, id: string = crypto.randomUUID(), quote?: string) => {
  await p.project.branch({ id, from, quote, questionId: `${id}-q`, question });
  return id;
};
/** What the shared path function says the agent knows, in the fake model's words. */
const known = (of: string) => `Seen: ${pathOf(of, p.map().conversations, p.map().exchanges).map((item) => item.question).join(" | ")}`;

test("branches know exactly what came before them, all running at once", async () => {
  const one = await ask("one");
  const two = await ask("two");
  await ask("three");
  const [a, b] = await Promise.all([branch(one.id, "from one"), branch(two.id, "from two"), p.project.ask(p.id, "m", "main goes on")]);
  await Promise.all([done(a), done(b), done(p.id)]);
  expect(answer(a)).toBe("Seen: one | from one");
  expect(answer(b)).toBe("Seen: one | two | from two");
  expect(answer(p.id)).toBe("Seen: one | two | three | main goes on");
  // A branch of a branch, and the branch going on.
  const c = await branch(p.view(a).exchanges[0]!.id, "deeper");
  await done(c);
  await ask("more", a);
  expect(answer(c)).toBe("Seen: one | from one | deeper");
  expect(answer(a)).toBe("Seen: one | from one | more");
  for (const id of [p.id, a, b, c]) expect(answer(id)).toBe(known(id));
  expect(p.view(a).conversation).toMatchObject({ name: "from one", from: { exchange: one.id }, unread: true });
});

test("a branch shares the parent's provider session id, also a branch of a branch", async () => {
  const first = await ask("one");
  const a = await branch(first.id, "a");
  const b = await branch((await done(a)).id, "b");
  await done(b);
  const other = await branch(undefined, "unrelated");
  await done(other);
  // The engine is private on purpose; this is the one thing worth looking inside for, because it costs money when wrong.
  const db = (p.project as unknown as { db: { db: { all: (sql: string) => Promise<{ value: string }[]> } } }).db.db;
  const rows = await db.all(
    `SELECT content AS value FROM pi_document_revisions WHERE document_id IN (SELECT id FROM pi_documents WHERE kind = 'pi.provider')`,
  );
  const ids = rows.flatMap(({ value }) => /"sessionId":"([^"]+)"/.exec(value)?.[1] ?? []);
  expect(new Set(ids).size).toBe(2);
  expect(ids.length).toBeGreaterThanOrEqual(4);
});

test("a branch about a passage sends the passage, and the question is stored as asked", async () => {
  const one = await ask("one");
  const a = await branch(one.id, "why?", undefined, "Seen: one");
  await done(a);
  expect(answer(a)).toBe("Seen: one | About this passage from your earlier answer:\n\n> Seen: one\n\nwhy?");
  expect(p.view(a).exchanges[0]!.question).toBe("why?");
});

test("sending the same branch twice makes one", async () => {
  const one = await ask("one");
  await Promise.all([branch(one.id, "x", "same"), branch(one.id, "x", "same")]);
  await done("same");
  expect(p.map().conversations).toHaveLength(2);
  expect(p.view("same").exchanges).toHaveLength(1);
});

test("branching needs an answer that has ended and was sent", async () => {
  await p.do(["bash", { command: "sleep 20" }]);
  await p.asked();
  const running = p.last();
  await p.project.ask(p.id, "never", "never sent");
  expect(branch(running.id, "x")).rejects.toThrow("Wait until");
  await p.project.stop(p.id);
  await p.until("both to end", () => p.view().exchanges.every((item) => item.closed));
  expect(branch("never", "x")).rejects.toThrow("never sent");
  // The stopped one can be branched from, and the agent knows about it.
  const a = await branch(running.id, "after the stop");
  await done(a);
  expect(answer(a)).toStartWith("Seen: DO ");
  expect(answer(a)).toEndWith("| after the stop");
});

test("a yes to file changes stays in the conversation it was given in", async () => {
  writeFileSync(join(root, "a.txt"), "a");
  await p.do(["write", { path: "a.txt", content: "b" }]);
  const { ask: question } = await p.asked();
  await p.project.decide(p.id, question!.action, question!.key, true, true);
  const first = await done(p.id);
  expect(p.view().conversation.mode).toBe("edits");
  const a = await branch(first.id, 'DO [["write",{"path":"a.txt","content":"c"}]]');
  const asked = await p.until("a question in the branch", () => p.view(a).exchanges[0]?.parts.find((part) => part.type === "tool" && part.ask));
  expect(asked).toBeDefined();
  expect(await Bun.file(join(root, "a.txt")).text()).toBe("b");
  await p.project.stop(a);
  await done(a);
});

test("removing takes the branches along, refuses while one works, and can be undone", async () => {
  const one = await ask("one");
  const a = await branch(one.id, "a");
  const b = await branch((await done(a)).id, 'DO [["bash",{"command":"sleep 9"}]]');
  await p.until("a question", () => p.view(b).exchanges[0]?.state === "waiting");
  expect(p.project.remove(a)).rejects.toThrow("still working");
  await p.project.stop(b);
  await done(b);
  expect((await p.project.remove(a)).sort()).toEqual([a, b].sort());
  expect(p.view(b).conversation.removed).toBe(true);
  expect(p.project.ask(a, "z", "z")).rejects.toThrow("removed");
  await p.project.restore([b]);
  expect(p.map().conversations.some((item) => item.removed)).toBe(false);
});

test("what is taken out of the bin takes its branches along, stays away after a restart, and leaves the rest", async () => {
  const one = await ask("one");
  const a = await branch(one.id, "a");
  const b = await branch((await done(a)).id, "b");
  await done(b);
  const c = await branch(one.id, "c");
  await done(c);
  const trashed = () => p.map().conversations.filter((item) => item.trashed).map(({ id }) => id).sort();
  await p.project.trash([a]); // it is not in the bin
  expect(trashed()).toEqual([]);
  await p.project.remove(b);
  await p.project.remove(a);
  await p.project.remove(c);
  await p.project.trash([a]);
  expect(trashed()).toEqual([a, b].sort());
  await p.project.close();
  p = await openProject(base);
  expect(trashed()).toEqual([a, b].sort());
  await p.project.restore([c]);
  expect([p.view(c).conversation.removed, p.view().conversation.removed, trashed()]).toEqual([false, false, [a, b].sort()]);
});

test("branches, names, places and unread marks are there after a restart", async () => {
  const one = await ask("one");
  const a = await branch(one.id, "a");
  await done(a);
  await p.project.rename(a, "  Second   try ");
  await p.project.seen(p.id);
  await p.project.setLayout([{ id: a, x: 10, y: 20, open: true }, { id: "unknown", x: 1 }], "page");
  await p.project.close();
  p = await openProject(base);
  expect(p.view(a).conversation).toMatchObject({ name: "Second try", from: { exchange: one.id }, unread: true });
  expect(p.view().conversation.unread).toBe(false);
  expect(p.map().layout).toEqual([{ id: a, x: 10, y: 20, open: true }]);
  // The size of a collapsed box is kept apart from its size when it is open.
  await p.project.setLayout([{ id: a, w: 500, h: 400, open: false, lowW: 260, lowH: 120 }], "page");
  expect(p.map().layout).toMatchObject([{ id: a, w: 500, h: 400, open: false, lowW: 260, lowH: 120 }]);
  await p.project.setLayout([{ id: a, w: 500, h: 900, open: true, roomy: true }], "page");
  await p.project.close();
  p = await openProject(base);
  expect(p.map().layout).toEqual([{ id: a, w: 500, h: 900, open: true, roomy: true }]);
  await ask("go on", a);
  expect(answer(a)).toBe("Seen: one | a | go on");
});

test("the first question of a branch or a new conversation goes to the model picked for it, and the parent keeps its own", async () => {
  const small = fauxProvider({ provider: "small", models: [{ id: "small-1" }] });
  small.setResponses([fauxAssistantMessage("Small here"), fauxAssistantMessage("Small again")]);
  p.fake.models.setProvider(small.provider);
  const model = { provider: "small", modelId: "small-1" };
  const one = await ask("one");
  for (const from of [one.id, undefined]) {
    const id = crypto.randomUUID();
    await p.project.branch({ id, from, questionId: `${id}-q`, question: "short, please", model });
    await done(id);
    expect(answer(id)).toStartWith("Small");
    expect(p.view(id).conversation.model).toMatchObject(model);
  }
  expect(p.view().conversation.model).toMatchObject(p.fake.model);
  await ask("two");
  expect(answer(p.id)).toBe("Seen: one | two");
});

test("a question asked again takes the conversation back, and the old answers can return as a branch", async () => {
  const one = await ask("one");
  const two = await ask("two");
  await ask("three");
  const { earlier, removed } = await p.project.rewind(two.id, { questionId: "again", question: "two, better" });
  await done(p.id);
  expect([answer(p.id), removed]).toEqual(["Seen: one | two, better", true]);
  expect(p.view().exchanges.map((item) => [item.question, item.number])).toEqual([["one", 1], ["two, better", 2]]);
  // Sent twice, it is asked once.
  expect(await p.project.rewind(two.id, { questionId: "again", question: "two, better" })).toEqual({});
  await p.project.restore([earlier!]);
  await ask("four", earlier!);
  expect([answer(earlier!), answer(earlier!)]).toEqual([known(earlier!), "Seen: one | two | three | four"]);
  // What it went back to is still a place to branch from and to go back to, also after a restart.
  await p.project.close();
  p = await openProject(base);
  expect(p.view(earlier!).conversation).toMatchObject({ from: { exchange: one.id }, removed: false });
  await done(await branch(one.id, "side", "s"));
  expect(answer("s")).toBe("Seen: one | side");
  await p.project.rewind("again", { questionId: "third", question: "two, best" });
  await done(p.id);
  await ask("on");
  expect(answer(p.id)).toBe("Seen: one | two, best | on");
  expect(answer(p.id)).toBe(known(p.id));
});

test("going back to the first question renames the conversation, and answers with branches stay in sight", async () => {
  const one = await ask("one");
  const side = await branch(one.id, "side");
  await done(side);
  const { earlier, removed } = await p.project.rewind(one.id, { questionId: "a", question: "uno" });
  await done(p.id);
  expect([answer(p.id), p.view().conversation.name, removed]).toEqual(["Seen: uno", "uno", false]);
  await ask("deeper", side);
  expect([answer(side), known(side)]).toEqual(["Seen: one | side | deeper", "Seen: one | side | deeper"]);
  // The first question of a branch goes back to where it branched off.
  const first = p.view(side).exchanges[0]!;
  await p.project.rewind(first.id, { questionId: "b", question: "other side" });
  await done(side);
  expect(answer(side)).toBe("Seen: one | other side");
  // Removing takes along what branched from it, and only that.
  await p.project.remove(earlier!);
  expect([p.view(side).conversation.removed, p.view().conversation.removed]).toEqual([true, false]);
});

test("no going back while an agent works there, and a failed question can be changed", async () => {
  const one = await ask("one");
  await p.do(["bash", { command: "echo hi" }]);
  await p.asked();
  await expect(p.project.rewind(one.id, { questionId: "x", question: "uno" })).rejects.toThrow("still working");
  expect(p.view().exchanges.length).toBe(2);
  await p.project.stop(p.id);
  const stopped = await done(p.id);
  await expect(p.project.rewind(stopped.id, { questionId: "x", question: " " })).rejects.toThrow("Write a question");
  await p.project.rewind(stopped.id, { questionId: "x", question: "just words" });
  await done(p.id);
  expect(answer(p.id)).toBe("Seen: one | just words");
});
