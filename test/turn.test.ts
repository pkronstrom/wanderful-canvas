import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

const start = async (...calls: [string, object][]) => {
  const id = crypto.randomUUID();
  await p.project.branch({ id, questionId: crypto.randomUUID(), question: `DO ${JSON.stringify(calls)}` }, p.fake.model);
  return id;
};
const tools = (id: string) => p.view(id).exchanges.at(-1)?.parts.filter((part) => part.type === "tool") ?? [];
const allow = async (id: string) => {
  const ask = await p.until("a question", () => tools(id).find((tool) => tool.ask)?.ask);
  await p.project.decide(id, ask.action, ask.key, true, false);
};
const ended = (id: string) => p.until("the end", () => p.view(id).exchanges.at(-1)?.closed);
const file = (name: string) => join(root, name);

test("a change waits until the other conversation's answer has ended, and says for whom", async () => {
  const a = await start(["bash", { command: "echo a1 >> log" }], ["bash", { command: "echo a2 >> log" }]);
  await allow(a);
  await p.until("the second question", () => tools(a)[0]?.state === "done" && tools(a)[1]?.ask);
  const b = await start(["bash", { command: "echo b >> log" }]);
  await allow(b);
  const note = await p.until("the reason", () => tools(b)[0]?.note);
  expect(note).toContain("Waiting for “DO");
  // It needs nothing from the user, so it does not say so.
  expect(p.view(b).exchanges[0]!.state).toBe("running");
  await Bun.sleep(1200);
  expect(readFileSync(file("log"), "utf8")).toBe("a1\n");
  await allow(a);
  await ended(a);
  await ended(b);
  expect(readFileSync(file("log"), "utf8")).toBe("a1\na2\nb\n");
});

test("reading never waits, and stopping gives the turn away", async () => {
  writeFileSync(file("a.txt"), "plum");
  const a = await start(["bash", { command: "touch started; sleep 20" }]);
  await allow(a);
  await p.until("the command", () => existsSync(file("started")));
  const reader = await start(["read", { path: "a.txt" }]);
  await ended(reader);
  const b = await start(["write", { path: "b.txt", content: "b" }]);
  await allow(b);
  await p.until("the reason", () => tools(b)[0]?.note);
  await p.project.stop(a);
  await ended(b);
  expect(readFileSync(file("b.txt"), "utf8")).toBe("b");
});

test("a file the first one changed is not overwritten by the one that waited", async () => {
  writeFileSync(file("a.txt"), "old");
  const a = await start(["bash", { command: "touch started; sleep 0.6; echo a > a.txt" }]);
  const b = await start(["write", { path: "a.txt", content: "b" }]);
  await allow(a);
  await p.until("the command", () => existsSync(file("started")));
  await allow(b);
  await ended(b);
  expect(readFileSync(file("a.txt"), "utf8")).toBe("a\n");
  expect(tools(b)[0]!.state).toBe("refused");
});

test("a program left in the background keeps the turn until it is let go", async () => {
  const a = await start(["bash", { command: "sleep 20 >/dev/null 2>&1 &" }]);
  await allow(a);
  await ended(a);
  const b = await start(["write", { path: "b.txt", content: "b" }]);
  await allow(b);
  expect(await p.until("the reason", () => tools(b)[0]?.note)).toContain("a command from “DO");
  const left = await p.until("the command in the list", () => p.map().commands[0]);
  expect(left.locks).toBe(true);
  p.project.command(left.id, "end");
  await ended(b);
  expect(existsSync(file("b.txt"))).toBe(true);
}, 10_000);

test("after a restart the conversation that was changing files goes on first", async () => {
  const a = await start(["bash", { command: "echo a1 >> log" }], ["bash", { command: "echo a2 >> log" }]);
  await allow(a);
  await p.until("the second question", () => tools(a)[1]?.ask);
  await p.project.close();
  p = await openProject(base);
  await p.until("the question again", () => tools(a)[1]?.ask);
  const b = await start(["bash", { command: "echo b >> log" }]);
  await allow(b);
  await p.until("the reason", () => tools(b)[0]?.note);
  await allow(a);
  await ended(a);
  await ended(b);
  expect(readFileSync(file("log"), "utf8")).toBe("a1\na2\nb\n");
}, 10_000);
