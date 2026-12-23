import { afterEach, beforeEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { partOf, readSummary } from "../src/engine/summary.ts";
import { smallOf } from "../src/engine/models.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(() => void ({ base } = folders()));
afterEach(async () => {
  await p?.project.close();
  rmSync(base, { recursive: true, force: true });
});
const open = async (on = true, words?: string) => (p = await openProject(base, undefined, undefined, undefined, { on, models: {}, words }));
const fold = (folded: boolean) => p.project.setLayout([{ id: p.id, x: 0, y: 0, open: !folded }], "page");
const summary = () => p.view().conversation.summary;
const LONG = "LONG one";

test("collapsing writes a summary once, and an answer that ends while it is collapsed writes the next", async () => {
  await open();
  await p.ask(LONG);
  const first = await p.ended();
  await fold(true);
  await p.until("a summary", summary);
  expect(summary()).toEqual({ title: "Title 1", text: "Summary 1 of it.", upTo: first.id });
  // It was called after its question.
  expect(p.view().conversation.name).toBe("Title 1");
  await fold(false);
  await fold(true);
  await p.project.setLayout([{ id: p.id, x: 50, y: 0, open: false }], "page");
  await Bun.sleep(60);
  expect(p.fake.summed.length).toBe(1);
  await p.ask("LONG two");
  await p.until("the next one", () => summary()?.text.startsWith("Summary 2"));
  expect(summary()!.upTo).toBe(p.last().id);
  expect(p.fake.summed[1]!.conversation.map((one) => one.question)).toEqual([LONG, "LONG two"]);
  await p.project.close();
  await open();
  expect([summary()!.text, p.view().conversation.name]).toEqual(["Summary 2 of it.", "Title 1"]);
});

test("none is written when it is off, the answer is short, or the model fails", async () => {
  await open(false);
  await p.ask(LONG);
  await p.ended();
  await fold(true);
  await Bun.sleep(60);
  expect(p.fake.summed.length).toBe(0);
  await p.project.close();
  await open();
  await fold(false);
  p.fake.fail(true);
  await fold(true);
  await p.until("a try", () => p.fake.summed.length === 1);
  await Bun.sleep(30);
  expect([summary(), p.last().state]).toEqual([undefined, "finished"]);
  p.fake.fail(false);
  const short = crypto.randomUUID();
  await p.project.branch({ id: short, questionId: "s", question: "hi" });
  await p.until("the end", () => p.view(short).exchanges.at(-1)?.closed);
  await p.project.setLayout([{ id: short, x: 0, y: 900, open: false }], "page");
  await Bun.sleep(60);
  expect(p.fake.summed.length).toBe(1);
});

test("a name that the user gave stays, and a summary from before there were titles, or that is a list, is written again", async () => {
  await open();
  await p.ask(LONG);
  const { id } = await p.ended();
  await p.project.rename(p.id, "Mine");
  await fold(true);
  await p.until("a summary", summary);
  expect(p.view().conversation.name).toBe("Mine");
  await p.project.close();
  const db = new Database(join(base, "home/projects/p/project.db"));
  db.run("UPDATE conversation SET summary = ? WHERE id = ?", [JSON.stringify({ text: "Old", upTo: id }), p.id]);
  db.close();
  await open();
  await fold(false);
  await fold(true);
  await p.until("a new one", () => summary()?.title);
  expect(summary()!.text).toBe("Summary 1 of it.");
  await p.project.close();
  const again = new Database(join(base, "home/projects/p/project.db"));
  again.run("UPDATE conversation SET summary = ? WHERE id = ?", [JSON.stringify({ title: "T", text: "- One\n- Two", upTo: id }), p.id]);
  again.close();
  await open();
  await fold(false);
  await fold(true);
  await p.until("one without a list", () => summary()?.text === "Summary 1 of it.");
});

test("a title is read with or without marks, and a missing or endless one is left out", () => {
  expect(readSummary("# Coast route.\n\nIt is `40 km` shorter.\n**Open:** Which hut?")).toEqual({ title: "Coast route", text: "It is `40 km` shorter. **Open:** Which hut?" });
  expect(readSummary("# Hut\n- One\n  goes on\n* Two\n3. Three\n\n- **Open:** Which?\n- Five\n- Six")).toEqual({ title: "Hut", text: "One goes on Two Three **Open:** Which? Five Six" });
  const long = readSummary(`# Hut\nIt is 1.5 km away. ${"It has a stove and wood. ".repeat(20)}`).text;
  expect([long.length <= 280, long.endsWith("wood."), readSummary("word ".repeat(100)).text.endsWith("word…")]).toEqual([true, true, true]);
  expect(readSummary("Only words")).toEqual({ title: "", text: "Only words" });
  expect(readSummary(`# ${"long ".repeat(20)}\nWords`)).toEqual({ title: "", text: "Words" });
});

test("a long conversation is cut to its newest part, and only known providers have a small model", async () => {
  const part = partOf(Array.from({ length: 30 }, (_, i) => ({ question: `q${i}`, answer: `start${"x".repeat(9000)}end${i}` })));
  expect(part.length).toBeLessThan(8);
  expect([part.at(-1)!.question, part.at(-1)!.answer.endsWith("end29"), JSON.stringify(part).length < 26_000]).toEqual(["q29", true, true]);
  const models = { getModels: (provider?: string) => (provider === "openai" ? ["gpt-6-luna", "gpt-6.1-luna", "gpt-6.1-sol"] : ["qwen"]).map((id) => ({ id, provider })) } as never;
  expect([smallOf(models, "openai")?.id, smallOf(models, "local")?.id]).toEqual(["gpt-6.1-luna", undefined]);
});

test("the user's own instructions are used, keep their lines, and have a summary written again", async () => {
  await open();
  await p.ask(LONG);
  await p.ended();
  await fold(true);
  await p.until("a summary", summary);
  await p.project.close();
  await open(true, "As a list.");
  await fold(false);
  await fold(true);
  await p.until("a new one", () => summary()?.words === "As a list.");
  expect(p.fake.summed.length).toBe(1);
  await fold(false);
  await fold(true);
  await Bun.sleep(60);
  expect(p.fake.summed.length).toBe(1);
  expect(readSummary("# T\n- One\n- Two", true)).toEqual({ title: "T", text: "- One\n- Two" });
  expect(readSummary("# T\n- One\n- Two").text).toBe("One Two");
});
