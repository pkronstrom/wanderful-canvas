import { afterEach, beforeEach, expect, test } from "bun:test";
import { folders, openProject } from "./helpers.ts";

let base: string;
let p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
});
afterEach(() => p.project.close());

const options = [{ name: "Train", about: "Slow and calm" }, { name: "Car" }, { name: "Boat" }];
const asked = () => p.until("a question", () => p.last()?.state === "waiting" && p.last().parts.find((part) => part.type === "tool" && part.question?.key)) as Promise<ReturnType<typeof p.tools>[number]>;
const ask = async (more = {}) => { await p.do(["ask_user", { question: "How do we go?", options, ...more }]); return asked(); };
const reply = (part: Awaited<ReturnType<typeof asked>>, answer: { chosen?: number[]; words?: string; skip?: boolean }) => p.project.answerAgent(p.id, part.question!.action!, part.question!.key!, { chosen: [], words: "", ...answer });

test("the user picks an option and adds words, and the agent goes on with both", async () => {
  // Auto lets things run by itself, but it never answers for the user.
  await p.project.setMode(p.id, "auto");
  const part = await ask();
  expect([part.question!.text, part.question!.options.length, part.ask]).toEqual(["How do we go?", 3, undefined]);
  await reply(part, { chosen: [0], words: " On Monday " });
  await p.ended();
  expect(p.tools()[0]!.question).toMatchObject({ text: "How do we go?", answer: "Train\nOn Monday" });
  expect(p.tools()[0]!.question!.key).toBeUndefined();
  expect(p.answer()).toContain("The user answered: Train\nOn Monday");
  await expect(reply(part, { chosen: [1] })).rejects.toThrow("already answered");
});

test("only what was offered can be picked, and an empty answer is none", async () => {
  const part = await ask();
  for (const wrong of [{ chosen: [3] }, { chosen: [-1] }, { chosen: [Number.NaN] }, { chosen: [0, 1] }, { words: "  " }, { words: "x".repeat(10_001) }]) await expect(reply(part, wrong)).rejects.toThrow();
  await expect(p.project.answerAgent(p.id, part.question!.action!, "other", { chosen: [0], words: "" })).rejects.toThrow();
  // It is no permission, so it cannot be answered as one.
  await expect(p.project.decide(p.id, part.question!.action!, part.question!.key!, true, false)).rejects.toThrow();
  expect(p.last().state).toBe("waiting");
  await reply(part, { skip: true });
  await p.ended();
  expect(p.answer()).toContain("You decide");
});

test("several can be picked when the agent says so, and a question can be open", async () => {
  await reply(await ask({ several: true }), { chosen: [2, 0, 0] });
  await p.ended();
  expect(p.tools()[0]!.question!.answer).toBe("Train, Boat");
  await reply(await ask({ options: undefined }), { words: "On foot" });
  await p.ended();
  expect(p.tools()[0]!.question!.answer).toBe("On foot");
});

test("two questions of one answer wait side by side", async () => {
  await p.do(["ask_user", { question: "One?" }], ["ask_user", { question: "Two?" }]);
  const both = await p.until("both", () => { const open = p.tools().filter((part) => part.question?.key); return open.length === 2 && open; });
  await reply(both[1]!, { words: "second" });
  await reply(both[0]!, { words: "first" });
  await p.ended();
  expect(p.tools().map((part) => part.question!.answer)).toEqual(["first", "second"]);
});

test("a question waits through a restart, and can be stopped", async () => {
  await ask();
  await p.project.close();
  p = await openProject(base);
  const part = await p.until("the question again", () => p.map().exchanges.flatMap((one) => one.parts).find((one) => one.type === "tool" && one.question?.key)) as Awaited<ReturnType<typeof asked>>;
  const of = p.map().exchanges.find((one) => one.parts.some((other) => other === part))!.conversationId;
  await p.project.answerAgent(of, part.question!.action!, part.question!.key!, { chosen: [1], words: "" });
  await p.until("the end", () => p.map().exchanges.some((one) => one.conversationId === of && one.state === "finished" && one.parts.some((other) => other.type === "tool" && other.question?.answer === "Car")));
  await ask();
  await p.project.stop(p.id);
  await p.ended();
  expect([p.last().state, p.tools()[0]!.question]).toEqual(["stopped", undefined]);
});

test("a question that cannot be shown well goes back to the agent", async () => {
  for (const wrong of [{ question: " " }, { options: Array.from({ length: 7 }, (_, at) => ({ name: `${at}` })) }, { options: [{ name: "A" }, { name: "A" }] }, { options: [{ name: " " }] }]) {
    await p.do(["ask_user", { question: "What?", ...wrong }]);
    await p.ended();
    expect(p.tools()[0]!.state).toBe("refused");
  }
});
