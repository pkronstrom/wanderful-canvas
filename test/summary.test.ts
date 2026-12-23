import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { partOf } from "../src/engine/summary.ts";
import { smallOf } from "../src/engine/models.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(() => void ({ base } = folders()));
afterEach(async () => {
  await p?.project.close();
  rmSync(base, { recursive: true, force: true });
});
const open = async (on = true) => (p = await openProject(base, undefined, undefined, undefined, { on, models: {} }));
const fold = (folded: boolean) => p.project.setLayout([{ id: p.id, x: 0, y: 0, open: !folded }], "page");
const summary = () => p.view().conversation.summary;
const LONG = "LONG one";

test("collapsing writes a summary once, and an answer that ends while it is collapsed writes the next", async () => {
  await open();
  await p.ask(LONG);
  const first = await p.ended();
  await fold(true);
  await p.until("a summary", summary);
  expect(summary()).toEqual({ text: "Summary 1 of it.", upTo: first.id });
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
  expect(summary()!.text).toBe("Summary 2 of it.");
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

test("a long conversation is cut to its newest part, and only known providers have a small model", async () => {
  const part = partOf(Array.from({ length: 30 }, (_, i) => ({ question: `q${i}`, answer: `start${"x".repeat(9000)}end${i}` })));
  expect(part.length).toBeLessThan(8);
  expect([part.at(-1)!.question, part.at(-1)!.answer.endsWith("end29"), JSON.stringify(part).length < 26_000]).toEqual(["q29", true, true]);
  const models = { getModels: (provider?: string) => (provider === "openai" ? ["gpt-6-luna", "gpt-6.1-luna", "gpt-6.1-sol"] : ["qwen"]).map((id) => ({ id, provider })) } as never;
  expect([smallOf(models, "openai")?.id, smallOf(models, "local")?.id]).toEqual(["gpt-6.1-luna", undefined]);
});
