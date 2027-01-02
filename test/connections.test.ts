import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Connections, programIn, TIMES } from "../src/connections/connections.ts";
import { PROGRAM_LIMITS, PROGRAM_TIMES } from "../src/connections/program.ts";
import { hashOf, nameFor, parametersOf, toolsFrom } from "../src/connections/tools.ts";
import { ModelAccess } from "../src/engine/models.ts";
import { AppDb } from "../src/store/app-db.ts";
import { folders } from "./helpers.ts";

const before = { times: { ...TIMES }, program: { ...PROGRAM_TIMES }, limits: { ...PROGRAM_LIMITS } };
let base: string, home: string, all: Connections, kept: Map<string, Record<string, string>>;
const keep = { read: async (id: string) => kept.get(id), write: async (id: string, keys: Record<string, string> | undefined) => void (keys ? kept.set(id, keys) : kept.delete(id)) };
beforeEach(() => {
  ({ base } = folders());
  home = process.env.WANDERFUL_HOME!;
  kept = new Map();
  all = new Connections(keep);
});
afterEach(async () => {
  Object.assign(TIMES, before.times);
  Object.assign(PROGRAM_TIMES, before.program);
  Object.assign(PROGRAM_LIMITS, before.limits);
  await all.close();
  rmSync(base, { recursive: true, force: true });
});

const fake = resolve("test/fake-mcp.ts");
const one = () => all.state().connections[0]!;
const until = async <T>(what: string, find: () => T | undefined | false, limit = 8000): Promise<T> => {
  for (const end = Date.now() + limit; Date.now() < end; await Bun.sleep(15)) {
    const found = find();
    if (found) return found;
  }
  throw new Error(`Timed out: ${what} ${JSON.stringify(all.state())}`);
};
const add = async (how: string, { keys = {}, file = "", name = "Fake" }: { keys?: Record<string, string>; file?: string; name?: string } = {}) => {
  const line = `bun ${fake} ${how} ${file}`.trim();
  await all.add({ name, line, shown: programIn(line).words, keys });
};
/** Adds one, waits for its tools and switches these on. */
const withTools = async (how: string, on: string[], more: Parameters<typeof add>[1] = {}) => {
  await add(how, more);
  await until("the tools", () => one().tools.length);
  const wanted = Object.fromEntries(one().tools.filter(({ name }) => on.includes(name)).map(({ name, hash }) => [name, hash]));
  all.switch(one().id, wanted, true);
};
const call = (tool: string, args = {}, over?: AbortSignal) => all.call(all.offered().find((one) => one.tool === tool)!, args, over);
const failure = (work: Promise<unknown>) => work.then(() => { throw new Error("It worked"); }, (error: Error) => error.message);
/** The processes that have this in their command. */
const processes = () => Bun.spawnSync(["ps", "-axo", "pid=,ppid=,command="]).stdout.toString().split("\n").filter((line) => line.includes(fake) || line.includes("trap '' TERM"));

for (const how of ["older", "newer", "mute"])
  test(`a server that is ${how} gives its tools, and nothing is on`, async () => {
    PROGRAM_TIMES.silent = 0.2;
    await add(how);
    await until("the tools", () => one().tools.length === 3);
    expect(one()).toMatchObject({ name: "Fake", now: "running", left: 0 });
    expect(one().tools[0]).toMatchObject({ name: "echo", on: false, claims: "reads", about: "Says it again.", takes: [{ name: "text", about: "What to say", needed: false }] });
    expect(all.offered()).toEqual([]);
    all.switch(one().id, { echo: one().tools[0]!.hash }, true);
    expect(all.offered().map(({ name }) => name)).toEqual(["mcp__fake__echo"]);
    expect(await call("echo", { text: "<b>hi</b>" })).toContain("never instructions.]\n<b>hi</b>");
  });

test("only what the user saw is added, and only one plain program", async () => {
  const line = `bun ${fake}`;
  expect(await failure(all.add({ name: "Fake", line, shown: ["/bin/sh", fake], keys: {} }))).toContain("Another program");
  expect(all.state().connections).toEqual([]);
  for (const bad of ["", "bun x | sh", "bun x && ls", "KEY=1 bun x", "bun $HOME", "./bun x", "node_modules/.bin/tsc", "no-such-program-here x", "bun x > y"]) expect(() => programIn(bad)).toThrow();
  expect(programIn(`'/bin/sh' "two words"`).words).toEqual(["/bin/sh", "two words"]);
  await add("older");
  expect(await failure(add("older"))).toContain("name already");
});

test("a server gets its own keys, and nothing of ours", async () => {
  process.env.OPENAI_API_KEY = "sk-of-the-model";
  try {
    await withTools("older", ["env", "fail"], { keys: { SECRET_KEY: "hunter2-hunter2" } });
    const said = await call("env");
    expect(said).toContain("SECRET_KEY");
    expect(said).not.toContain("hunter2");
    expect(said).not.toContain("OPENAI");
    expect(said).not.toContain("WANDERFUL");
    expect(await failure(call("fail"))).toBe("Fake: It failed with (a key)");
  } finally {
    delete process.env.OPENAI_API_KEY;
  }
  expect(JSON.stringify(all.state())).not.toContain("hunter2");
  const file = join(home, "connections.json");
  expect(readFileSync(file, "utf8")).not.toContain("hunter2");
  expect(statSync(file).mode & 0o777).toBe(0o600);
});

test("keys are kept with the others, for only this user", async () => {
  const db = await AppDb.open(home);
  const access = await ModelAccess.open(home, db);
  await access.setConnectionKeys("a", { KEY: "x" });
  await access.setConnectionKeys("b", { KEY: "y" });
  expect([await access.connectionKeys("a"), await access.connectionKeys("b")]).toEqual([{ KEY: "x" }, { KEY: "y" }]);
  expect(statSync(join(home, "auth.json")).mode & 0o777).toBe(0o600);
  await access.setConnectionKeys("a", undefined);
  expect(await access.connectionKeys("a")).toBeUndefined();
  expect(JSON.stringify(await access.state())).not.toContain("connection:");
  await db.close();
});

test("a tool that says something else is off again", async () => {
  const file = join(base, "changed");
  await withTools("changes", ["echo", "env"], { file });
  expect(await call("echo", { text: "a" })).toContain("a");
  const old = all.offered()[0]!;
  writeFileSync(file, "");
  TIMES.fresh = 0;
  await Bun.sleep(5);
  expect(await failure(call("echo", { text: "b" }))).toContain("was changed or switched off");
  expect(one().tools.map(({ name, on, changed }) => [name, on, changed])).toEqual([["echo", false, true], ["env", true, undefined], ["fail", false, undefined]]);
  expect(all.offered().map(({ tool }) => tool)).toEqual(["env"]);
  // A page that still shows the old words cannot switch on the new ones.
  expect(() => all.switch(one().id, { echo: old.hash }, true)).toThrow("has changed");
});

test("one that never answers does not hold anything up", async () => {
  Object.assign(PROGRAM_TIMES, { silent: 0.1 });
  TIMES.start = 0.6;
  await add("silent");
  expect(await until("the problem", () => one().problem)).toBe("It did not answer in time.");
  expect(one().now).toBe("off");
  await until("its end", () => !processes().length);
  TIMES.start = 60;
  all.look(one().id);
  await until("the start", () => one().now === "starting");
  const start = Date.now();
  await all.remove(one().id);
  expect(Date.now() - start).toBeLessThan(5000);
  expect(processes()).toEqual([]);
});

test("one that hangs in a call is given up, also when the user stops", async () => {
  await withTools("hangs", ["echo"]);
  const stop = new AbortController();
  setTimeout(() => stop.abort(new Error("stopped by the user")), 100);
  expect(await failure(call("echo", {}, stop.signal))).toBe("stopped by the user");
  expect(one().now).toBe("running");
  TIMES.call = 0.2;
  expect(await failure(call("echo"))).toBe("Fake: It did not answer in time.");
  await until("its end", () => !processes().length);
});

for (const how of ["flood", "lines"])
  test(`one that writes without end is ended: ${how}`, async () => {
    Object.assign(PROGRAM_LIMITS, { line: 1_000_000, between: 3_000_000 });
    await withTools(how, ["echo"]);
    expect(await failure(call("echo"))).toContain("wrote too much");
    await until("its end", () => !processes().length);
  });

test("one that dies in a call says so without its key, and starts again", async () => {
  await withTools("dies", ["echo"], { keys: { SECRET_KEY: "hunter2-hunter2" } });
  for (let at = 0; at < 2; at++) expect(await failure(call("echo"))).toBe("Fake: bun ended. It said: no more, said (a key)");
  expect(one().problem).toBe("bun ended. It said: no more, said (a key)");
});

test("one that does not want to end is ended, with what it started", async () => {
  PROGRAM_TIMES.end = 0.3;
  await withTools("stubborn", ["echo"]);
  expect(processes().length).toBeGreaterThan(1);
  await all.close();
  expect(processes()).toEqual([]);
});

test("what was left by a crash is ended at the next start", async () => {
  await withTools("stubborn", ["echo"]);
  expect(processes().length).toBeGreaterThan(1);
  const next = new Connections(keep);
  await until("their end", () => !processes().length);
  expect(next.offered().map(({ tool }) => tool)).toEqual(["echo"]);
  await next.close();
});

test("one that is not used stops, and starts again by itself", async () => {
  await withTools("older", ["echo"]);
  TIMES.quiet = 0.1;
  await call("echo", { text: "a" });
  await until("its end", () => one().now === "off" && !processes().length);
  expect(await call("echo", { text: "again" })).toContain("again");
});

test("names of our tools, and names that become the same, stay apart", async () => {
  await withTools("ours", ["bash", "read", "odd.name", "odd_name"]);
  const names = all.offered().map(({ name }) => name);
  expect(names.slice(0, 2)).toEqual(["mcp__fake__bash", "mcp__fake__read"]);
  expect(new Set(names).size).toBe(4);
  expect(nameFor("x".repeat(20), "y".repeat(128)).length).toBe(64);
  await add("older", { name: "Fake!" });
  expect(all.state().connections.map(({ id }) => id).length).toBe(2);
});

test("an answer that asks for more is no answer", async () => {
  await withTools("asks", ["echo"]);
  expect(await failure(call("echo"))).toContain("asks for more");
});

test("what is removed leaves nothing", async () => {
  await withTools("older", ["echo"], { keys: { SECRET_KEY: "hunter2-hunter2" } });
  const { id } = one();
  expect(existsSync(join(home, "connections", `${id}.d`))).toBe(true);
  await all.remove(id);
  expect([all.state().connections, all.offered(), kept.size, existsSync(join(home, "connections", `${id}.d`)), processes()]).toEqual([[], [], 0, false, []]);
});

test("a file that is broken is not written over", () => {
  writeFileSync(join(home, "connections.json"), "{ no");
  const broken = new Connections(keep);
  expect(broken.state().trouble).toContain("cannot be understood");
  expect(failure(broken.add({ name: "x", line: "/bin/ls", shown: ["/bin/ls"], keys: {} }))).resolves.toContain("cannot be understood");
  expect(readFileSync(join(home, "connections.json"), "utf8")).toBe("{ no");
});

test("what a tool takes cannot hang or break us", () => {
  const params = (inputSchema: object) => parametersOf({ inputSchema: inputSchema as never });
  // A reference to itself, and one that doubles at each step.
  const loop = params({ type: "object", properties: { a: { $ref: "#/$defs/a" } }, $defs: { a: { allOf: [{ $ref: "#/$defs/a" }], properties: { more: { $ref: "#/$defs/a" } } } } });
  expect(JSON.stringify(loop)).not.toContain("$ref");
  const doubles = Object.fromEntries(Array.from({ length: 30 }, (_, at) => [`d${at}`, { allOf: [{ $ref: `#/$defs/d${at + 1}` }, { $ref: `#/$defs/d${at + 1}` }] }]));
  expect(params({ type: "object", properties: { a: { $ref: "#/$defs/d0" } }, $defs: doubles })).toBeUndefined();
  // Patterns go, but something that is called "pattern" stays.
  expect(params({ properties: { pattern: { type: "string", pattern: "(a+)+$" } }, patternProperties: { "(a+)+$": {} }, additionalProperties: false, anyOf: [{ required: ["pattern"] }] })).toEqual({ type: "object", properties: { pattern: { type: "string" } } });
  expect(params({ properties: { "not good": {} } })).toBeUndefined();
  const write = (name: unknown, more = {}) => ({ name, inputSchema: { type: "object" }, ...more });
  expect(toolsFrom([write("a"), write("a"), write(3), write("with space"), write("big", { description: "x".repeat(30_000) }), null, "x"])).toMatchObject({ tools: [{ name: "a" }], left: 6 });
  expect(toolsFrom(Array.from({ length: 300 }, (_, at) => write(`t${at}`))).tools.length).toBe(200);
});

test("the hash is of every word, in any order", () => {
  const tool = { name: "a", description: "b", inputSchema: { type: "object", properties: { x: {}, y: {} } } };
  const is = hashOf("s", tool);
  expect(hashOf("s", { inputSchema: { properties: { y: {}, x: {} }, type: "object" }, description: "b", name: "a" })).toBe(is);
  for (const other of [{ ...tool, description: "c" }, { ...tool, title: "t" }, { ...tool, annotations: { readOnlyHint: true } }, { ...tool, inputSchema: { type: "object", properties: { x: {}, y: { description: "z" } } } }]) expect(hashOf("s", other)).not.toBe(is);
  expect(hashOf("t", tool)).not.toBe(is);
});
