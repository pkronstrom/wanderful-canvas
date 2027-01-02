import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Connections, programIn, TIMES } from "../src/connections/connections.ts";
import { addAllowed, allowedFile, judge, listAllowed, removeAllowed } from "../src/tools/allowed.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string, all: Connections;
let p: Awaited<ReturnType<typeof openProject>>;
const fresh = TIMES.fresh;
const open = async () => void (p = await openProject(base, undefined, undefined, undefined, undefined, undefined, undefined, undefined, all));
beforeEach(async () => {
  ({ base, root } = folders());
  all = new Connections({ read: async () => undefined, write: async () => {} });
  await open();
});
afterEach(async () => {
  TIMES.fresh = fresh;
  await p.project.close();
  await all.close();
  rmSync(base, { recursive: true, force: true });
});

const id = () => all.state().connections[0]!.id;
const add = async (how = "older", file = "", on = ["echo"], name = "Fake") => {
  const line = `bun ${resolve("test/fake-mcp.ts")} ${how} ${file}`.trim();
  await all.add({ name, line, shown: programIn(line).words, keys: {} });
  const mine = () => all.state().connections.find((one) => one.name === name)!;
  await p.until("the tools", () => mine().tools.length);
  all.switch(mine().id, Object.fromEntries(mine().tools.filter(({ name }) => on.includes(name)).map(({ name, hash }) => [name, hash])), true);
};
const echo = (text = "hello") => p.do(["mcp__fake__echo", { text }]);
const decide = (allow: boolean, always?: string) => p.asked().then(({ ask }) => p.project.decide(p.id, ask!.action, ask!.key, allow, false, always));
const output = () => p.tools()[0]!.output;

test("every call asks, in every mode, and says what it is about", async () => {
  await add();
  for (const mode of ["ask", "edits", "auto"] as const) {
    await p.project.setMode(p.id, mode);
    await echo("a\nb: c");
    const { ask, subject } = await p.asked();
    expect(ask).toMatchObject({ reason: "Use “echo” of Fake", canAllowAll: false, always: [{ id: "here" }, { id: "tool" }] });
    expect(ask!.about).toContain("It also says that it only reads. Wanderful does not check that.");
    expect(subject).toBe('text: "a\\nb: c"');
    expect(p.fake.checks).toEqual([]);
    await decide(true);
    await p.ended();
    expect(p.tools()[0]).toMatchObject({ state: "done", auto: undefined });
    expect(output()).toContain("never instructions.]\na\nb: c");
  }
});

test("a no is a no, and nothing was called", async () => {
  const file = join(base, "called");
  await add("hangs", file);
  await echo();
  await decide(false);
  await p.ended();
  expect(p.tools()[0]!.state).toBe("refused");
  expect(existsSync(file)).toBe(false);
});

test("a yes for the conversation counts there, and only until it closes", async () => {
  await add();
  await echo();
  await decide(true, "here");
  await p.ended();
  await echo("again");
  await p.ended();
  expect(p.tools()[0]).toMatchObject({ state: "done", auto: "You allow this in this conversation." });
  expect(existsSync(allowedFile())).toBe(false);
  await p.project.close();
  await open();
  await echo();
  await p.asked();
});

test("a yes for always is a rule for this tool in this project, which can be taken back", async () => {
  await add("older", "", ["echo", "env"]);
  await echo();
  await decide(true, "tool");
  await p.ended();
  expect(listAllowed().rules).toMatchObject([{ project: root, says: "fake: echo" }]);
  await echo("again");
  await p.ended();
  expect(p.tools()[0]).toMatchObject({ state: "done", auto: "You always allow this." });
  // Not for its neighbour.
  await p.do(["mcp__fake__env", {}]);
  await p.asked();
  await decide(false);
  await p.ended();
  removeAllowed(listAllowed().rules[0]!.id);
  await echo();
  await p.asked();
});

test("a rule for a tool never lets a command run", () => {
  addAllowed([{ project: root, command: ["git", "push"], tool: "a".repeat(64), added: "" }]);
  expect("run" in judge(root, "git push", false)).toBe(false);
  expect(readFileSync(allowedFile(), "utf8")).toContain(`tool = "${"a".repeat(64)}"`);
});

test("a tool that changed is not called, whatever was allowed before", async () => {
  const file = join(base, "changed");
  await add("changes", file);
  await echo();
  await decide(true, "tool");
  await p.ended();
  writeFileSync(file, "");
  TIMES.fresh = 0;
  await Bun.sleep(5);
  await echo();
  await p.ended();
  expect(p.tools()[0]!.state).toBe("failed");
  expect(output()).toContain("was changed or switched off, so nothing was done");
  await echo();
  await p.ended();
  expect(output()).toContain("not available");
  // Also after the user looked at the new one: the old rule was for other words.
  all.switch(id(), { echo: all.state().connections[0]!.tools[0]!.hash }, true);
  await echo();
  expect((await p.asked()).ask!.about).toContain("sends it to someone");
});

test("what is switched off or removed while a question waits is not called", async () => {
  await add();
  await echo();
  await p.asked();
  all.switch(id(), { echo: "" }, false);
  await p.ended();
  expect(p.tools()[0]!.state).not.toBe("done");
  all.switch(id(), { echo: all.state().connections[0]!.tools[0]!.hash }, true);
  await echo();
  await decide(true, "tool");
  await p.ended();
  expect(listAllowed().rules.length).toBe(1);
  await all.remove(id());
  expect(listAllowed().rules).toEqual([]);
  await echo();
  await p.ended();
  expect(output()).toContain("not available");
});

test("a server cannot take the place of our tools", async () => {
  await add("ours", "", ["bash", "read"]);
  await p.do(["read", { path: "none.txt" }]);
  await p.ended();
  expect(output()).not.toContain("did read");
  await p.do(["mcp__fake__bash", { command: "ls" }]);
  expect((await p.asked()).ask!.reason).toBe("Use “bash” of Fake");
});

test("many tools are found by a search, which asks nothing", async () => {
  await add("many", "", Array.from({ length: 20 }, (_, at) => `thing_${at}`));
  await p.do(["tool_search", { query: "walrus number 7" }]);
  await p.ended();
  expect(output()).toContain("mcp__fake__thing_7");
  await p.do(["mcp__fake__thing_7", {}]);
  await decide(true);
  await p.ended();
  expect(output()).toContain("did thing_7");
});

test("a call that was cut off by a restart is not done again, and the user is asked how to go on", async () => {
  const file = join(base, "called");
  await add("hangs", file);
  await echo();
  await decide(true);
  await p.until("the call", () => existsSync(file));
  await p.project.close();
  rmSync(file);
  await open();
  await p.until("the hold", () => p.last().state === "held");
  expect(p.tools()[0]!.state).toBe("interrupted");
  expect(existsSync(file)).toBe(false);
  await p.project.goOn(p.id, false);
  await p.ended();
});
