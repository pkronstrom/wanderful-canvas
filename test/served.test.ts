import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { summarise } from "../src/engine/summary.ts";
import { ModelAccess } from "../src/engine/models.ts";
import { readManifest } from "../src/manifest.ts";
import { Plugins } from "../src/plugins.ts";
import { MODEL_TIMES, ModelServers } from "../src/services/model-servers.ts";
import { serving } from "./fake-served.ts";
import { folders, openProject } from "./helpers.ts";

const [path, times] = [process.env.PATH, { ...MODEL_TIMES }];
let base: string, port: number, plugins: Plugins, served: ModelServers, access: ModelAccess;
const more: ModelServers[] = [];
beforeEach(async () => {
  ({ base } = folders());
  mkdirSync(join(base, "bin"));
  process.env.PATH = `${join(base, "bin")}:${path}`;
  make(`exec ${process.execPath} ${join(import.meta.dir, "fake-served.ts")} "$@"`);
  port = freePort();
  plugins = new Plugins();
  MODEL_TIMES.look = 0.03;
  access = await ModelAccess.open(join(base, "home"), { setting: async () => undefined, set: async () => {} });
  served = open();
});
afterEach(async () => {
  for (const one of more.splice(0)) await one.close();
  process.env.PATH = path;
  Object.assign(MODEL_TIMES, times);
  rmSync(base, { recursive: true, force: true });
});
const make = (script: string) => { writeFileSync(join(base, "bin/serve-it"), `#!/bin/sh\n${script}\n`); chmodSync(join(base, "bin/serve-it"), 0o755); };
const freePort = () => { const one = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() }); const { port } = one; one.stop(true); return port!; };
const open = () => {
  const one: ModelServers = new ModelServers(() => new Plugins().served(), (all) => access.useServed(all, (model, signal) => one.take(model, signal)));
  more.push(one);
  return one;
};
const ran = () => (existsSync(join(base, "ran.txt")) ? readFileSync(join(base, "ran.txt"), "utf8").trim().split("\n") : []);
const note = (name: string, there = true) => (there ? writeFileSync(join(base, name), "") : rmSync(join(base, name), { force: true }));
const has = async (find: () => unknown, limit = 8000) => { for (const end = Date.now() + limit; Date.now() < end; await Bun.sleep(20)) if (await find()) return true; return false; };

const manifest = (change: object = {}, want: object = {}) => ({
  api: 2, id: "mine", name: "Mine", version: "1", description: "Models of my own.",
  attaches: [{ to: "models.serve", at: `http://127.0.0.1:${port}/v1`, start: "serve", models: [{ id: "big", name: "Big", context: 100_000, thinks: true }, { id: "small", name: "Small", context: 8000 }], ...change }],
  wants: { serve: { program: "serve-it", words: ["{model}", String(port), base], why: "Run the models", learns: "nothing", ...want } },
});
const install = (on = true, change: object = {}) => {
  mkdirSync(join(base, "from"), { recursive: true });
  writeFileSync(join(base, "from/plugin.json"), JSON.stringify(manifest(change)));
  plugins.add(join(base, "from"));
  if (on) plugins.choose("mine", { enabled: true, want: { name: "serve", on: true } });
  served.changed();
};
/** A project whose conversations use these models. */
const project = async () => {
  const p = await openProject(base, undefined, undefined, undefined, undefined, undefined, undefined, served.answers);
  const from = access.models.getProvider("plugin:mine");
  if (from) p.fake.models.setProvider(from);
  const use = (id: string, conversation = p.id) => p.project.setModel(conversation, { provider: "plugin:mine", modelId: id });
  return { ...p, use, text: (of = p.id) => p.view(of).exchanges.at(-1)?.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("") };
};
const second = async (p: Awaited<ReturnType<typeof project>>, model: string, question: string) => {
  await p.project.branch({ id: "second", questionId: "s1", question, model: { provider: "plugin:mine", modelId: model } });
  return () => p.view("second").exchanges.at(-1);
};

test("a manifest with models needs no script, names one program, and says only what can be shown", () => {
  const read = (change: object = {}, want: object = {}, whole: object = {}) => readManifest(JSON.stringify({ ...manifest(change, want), ...whole }));
  expect(read().attaches[0]).toMatchObject({ to: "models.serve", start: "serve", models: [{ id: "big", thinks: true }, { id: "small" }] });
  const one = { id: "a/b:c", name: "A", word: "a", context: 8000 };
  expect(read({ models: [one] }, { words: ["x"] }).attaches).toHaveLength(1);
  for (const at of ["http://192.168.1.5:80/v1", "https://127.0.0.1:80/v1", "http://127.0.0.1/v1", "http://127.0.0.1.evil.example:80/v1", "http://a@127.0.0.1:80/v1", "http://127.0.0.1:80/v1?x=1", "http://127.0.0.1:80/../x", "http://127.0.0.1:99999/v1"])
    expect(() => read({ at })).toThrow("address of this computer");
  const wrong: [object, object, string][] = [
    [{ models: [] }, {}, "could not be read"], [{ models: [{ ...one, word: undefined }] }, {}, "“word”"], [{ models: [{ ...one, word: "--all" }] }, {}, "“word”"], [{ models: [{ ...one, context: 0 }] }, {}, "read at once"],
    [{ models: [one, one] }, {}, "twice"], [{ models: [{ ...one, name: "a\u202eb" }] }, {}, "name of a model"], [{ start: "other" }, {}, "does not ask for the program"], [{}, { words: ["{model}", "{port}"] }, "Only {model}"],
    [{}, { words: ["x"] }, "do not say which model"], [{}, { gives: "sound" }, "does not ask for the program"], [{}, { program: "bash" }, "cannot be allowed"],
  ];
  for (const [change, want, problem] of wrong) expect(() => read(change, want)).toThrow(problem);
  // Another program has nothing to do here.
  expect(() => read({}, {}, { wants: { ...manifest().wants, other: { program: "x", words: [], why: "x", learns: "x" } } })).toThrow("Only a plugin that reads links");
});

test("the models are listed only while the plugin is on and its program is allowed", async () => {
  const names = async () => (await access.state()).models.map(({ provider, from, name, served }) => [provider, from, name, served]);
  install(false);
  expect(await names()).toEqual([]);
  plugins.choose("mine", { enabled: true });
  served.changed();
  expect(await names()).toEqual([]);
  plugins.choose("mine", { want: { name: "serve", on: true } });
  served.changed();
  expect(await names()).toEqual([["plugin:mine", expect.stringMatching(/^On this/), "Big", true], ["plugin:mine", expect.stringMatching(/^On this/), "Small", true]]);
  expect(plugins.list()[0]!.details).toContainEqual({ name: "Model Big", code: `serve-it big ${port} ${base}` });
  // Other models are something else than what was agreed to.
  install(false, { models: [{ id: "other", name: "Other", context: 8000 }] });
  expect(await names()).toEqual([]);
  expect(plugins.list()[0]!.enabled).toBe(false);
});

test("a question starts its model, says so, and it stops when nobody needs it", async () => {
  install();
  const p = await project();
  await p.use("big");
  note("hold");
  await p.ask("Who are you?");
  await p.until("the words", () => p.last().wait?.startsWith("Starting Big"));
  expect(p.last().state).toBe("running");
  expect(await served.state()).toMatchObject([{ name: "Big", now: "starting" }, { name: "Small", now: "off" }]);
  MODEL_TIMES.idle = 0.3;
  note("load");
  note("hold", false);
  // The server is there, and only now loads the model.
  expect(await has(() => existsSync(join(base, "asked.txt")))).toBe(true);
  await Bun.sleep(200);
  expect(p.last().wait).toStartWith("Starting Big");
  note("load", false);
  expect(await p.ended()).toMatchObject({ state: "finished", wait: undefined });
  expect(p.text()).toBe("I am big");
  // The level of a new conversation is medium, which here means that it thinks.
  expect(readFileSync(join(base, "asked.txt"), "utf8")).toBe('big {"enable_thinking":true,"preserve_thinking":true}\n');
  expect(await has(() => ran().length === 2)).toBe(true);
  expect(ran()).toEqual(["+big", "-big"]);
  await p.project.close();
}, 20_000);

test("Stop works while it starts, and then nothing goes on", async () => {
  install();
  const p = await project();
  await p.use("big");
  note("hold");
  await p.ask("Who are you?");
  await p.until("the start", () => ran().length === 1 && p.last().wait);
  await p.project.stop(p.id);
  expect((await p.ended()).state).toBe("stopped");
  expect(await has(() => ran().includes("-big"))).toBe(true);
  expect(await has(async () => (await served.state())[0]!.now === "off")).toBe(true);
  // It can be asked again right away.
  note("hold", false);
  await p.ask("And now?");
  expect(await p.ended()).toMatchObject({ state: "finished" });
  await p.project.close();
}, 20_000);

test("one model runs at a time: an idle one makes room, and one that answers is waited for", async () => {
  install();
  const p = await project();
  await p.use("big");
  await p.ask("one");
  await p.ended();
  const other = await second(p, "small", "slow please");
  expect(await has(() => p.text("second") === "I am small")).toBe(true);
  expect(ran()).toEqual(["+big", "-big", "+small"]);
  await p.ask("two");
  await p.until("the words", () => p.last().wait === "Waiting for Small, which is answering in “slow please”");
  // Not by hand either, and it cannot be stopped there.
  expect(() => served.startNow("mine/big")).toThrow("It would stop Small, which is answering in “slow please”");
  await expect(served.stopNow("mine/small")).rejects.toThrow("Stop that first");
  expect(ran()).toHaveLength(3);
  note("go");
  expect(await p.ended()).toMatchObject({ state: "finished" });
  expect(other()!.state).toBe("finished");
  expect(ran()).toEqual(["+big", "-big", "+small", "-small", "+big"]);
  await p.project.close();
}, 30_000);

test("two that need the same model start it once, and one that gives up does not stop it", async () => {
  install();
  const p = await project();
  await p.use("big");
  note("hold");
  await p.ask("one");
  await p.until("the start", () => ran().length === 1 && p.last().wait);
  const other = await second(p, "big", "two");
  expect(await has(() => other()?.wait?.startsWith("Starting Big"))).toBe(true);
  await p.project.stop(p.id);
  await p.ended();
  note("hold", false);
  expect(await has(() => other()!.state === "finished")).toBe(true);
  expect(ran()).toEqual(["+big"]);
  await p.project.close();
}, 20_000);

test("a start that fails says why, once, and the next question tries again", async () => {
  // The engine tries again by itself after words like these.
  make(`echo x >> ${join(base, "tried.txt")}; echo "connection refused: no room for this model"; exit 1`);
  install();
  const p = await project();
  await p.use("big");
  await p.ask("one");
  const end = await p.until("the end", () => p.last().state === "failed" && p.last(), 30_000);
  expect(end.error).toBe("Big did not start. It said: connection refused: no room for this model");
  expect(readFileSync(join(base, "tried.txt"), "utf8")).toBe("x\n");
  expect((await served.state())[0]).toMatchObject({ now: "off", problem: end.error });
  await p.project.again(p.id);
  await p.until("another try", () => readFileSync(join(base, "tried.txt"), "utf8") === "x\nx\n");
  await p.project.stop(p.id);
  await p.project.close();
}, 45_000);

test("somebody else's server is used when it has the model, never stopped, and named when it has not", async () => {
  install();
  const theirs = serving(port, ["big"], base);
  const p = await project();
  await p.use("big");
  await p.ask("one");
  expect(await p.ended()).toMatchObject({ state: "finished" });
  expect(ran()).toEqual([]);
  expect((await served.state()).map(({ now }) => now)).toEqual(["other", "off"]);
  await p.use("small");
  await p.ask("two");
  expect((await p.ended()).error).toContain(`Another server is at 127.0.0.1:${port}, and it does not have Small. Wanderful did not start it`);
  expect((await fetch(`http://127.0.0.1:${port}/v1/models`)).ok).toBe(true);
  await theirs.stop(true);
  await p.project.close();
}, 20_000);

test("a server that calls the model something else is stopped again", async () => {
  install(true, { models: [{ id: "badly", name: "Badly", context: 8000 }] });
  const p = await project();
  await p.use("badly");
  await p.ask("one");
  expect((await p.ended()).error).toContain("it has no model with the name badly");
  expect(await has(() => ran().includes("-badly"))).toBe(true);
  await p.project.close();
}, 20_000);

test("a conversation whose model is gone says so, and its server is stopped", async () => {
  install();
  const p = await project();
  await p.use("big");
  await p.ask("one");
  await p.ended();
  plugins.choose("mine", { enabled: false });
  served.changed();
  p.fake.models.deleteProvider("plugin:mine");
  expect(await has(() => ran().includes("-big"))).toBe(true);
  await p.ask("two");
  expect((await p.ended()).error).toStartWith("big is not there now. Its provider was switched off");
  await p.project.close();
}, 20_000);

test("what helps along uses a model that is there, and never starts or swaps one", async () => {
  install();
  const said = [{ question: "a", answer: "b" }];
  const sum = (modelId: string) => summarise(access.models, { provider: "plugin:mine", modelId }, undefined, "t", said, new AbortController().signal);
  await expect(sum("big")).rejects.toThrow("only a question starts it");
  expect(ran()).toEqual([]);
  served.startNow("mine/big");
  expect(await has(async () => (await served.state())[0]!.now === "running")).toBe(true);
  expect(await sum("big")).toMatchObject({ text: "I am big" });
  await expect(sum("small")).rejects.toThrow("only a question starts it");
  await served.stopNow("mine/big");
  await expect(sum("big")).rejects.toThrow("does not answer");
  expect(ran()).toEqual(["+big", "-big"]);
}, 20_000);

test("a small model writes summaries beside the others: it starts the server, swaps nothing, and is waited for", async () => {
  const models = [{ id: "big", name: "Big", context: 100_000 }, { id: "other", name: "Other", context: 8000 }, { id: "org/tiny", name: "Tiny", context: 8000, small: true }];
  install(true, { models });
  const said = [{ question: "a", answer: "b" }];
  const sum = (question = "a") => summarise(access.models, { provider: "openai", modelId: "x" }, { all: { provider: "plugin:mine/small", modelId: "org/tiny" } }, question, said, new AbortController().signal);
  const state = await access.state();
  expect([state.models.map(({ modelId }) => modelId), state.here.map(({ name }) => name)]).toEqual([["big", "other"], ["Tiny"]]);
  expect(await sum()).toMatchObject({ text: "I am org/tiny" });
  expect(ran()).toEqual(["+big"]);
  // One of the plugin's own conversations gets it without a choice.
  expect(await summarise(access.models, { provider: "plugin:mine", modelId: "other" }, undefined, "t", said, new AbortController().signal)).toMatchObject({ text: "I am org/tiny" });
  expect(ran()).toEqual(["+big"]);
  const slow = sum("slow");
  expect(await has(async () => (await served.state()).at(-1)!.answering)).toBe(true);
  const p = await project();
  await p.use("other");
  await p.ask("hello");
  await Bun.sleep(200);
  expect(ran()).toEqual(["+big"]);
  note("go");
  expect(await slow).toMatchObject({ text: "I am org/tiny" });
  expect(await has(() => ran().length === 3)).toBe(true);
  expect(ran()).toEqual(["+big", "-big", "+other"]);
  // Without its plugin it is gone, and nothing else writes them.
  expect(await has(() => p.text() === "I am other")).toBe(true);
  plugins.choose("mine", { enabled: false });
  served.changed();
  await expect(sum()).rejects.toThrow("is not there now");
  expect(() => readManifest(JSON.stringify(manifest({ models: [models[2]] })))).toThrow("only small ones");
  await p.project.close();
}, 20_000);

test("one from before a crash is known again: used for the same model, and ended by itself", async () => {
  install();
  served.startNow("mine/big");
  expect(await has(async () => (await served.state())[0]!.now === "running")).toBe(true);
  // As after a crash: the first one never hears of it again.
  more.length = 0;
  MODEL_TIMES.idle = 0.3;
  served = open();
  served.tidy();
  const p = await project();
  await p.use("big");
  await p.ask("one");
  expect(await p.ended()).toMatchObject({ state: "finished" });
  expect(await has(() => ran().includes("-big"))).toBe(true);
  expect(ran()).toEqual(["+big", "-big"]);
  await p.project.close();
}, 20_000);

test("everything ends with the app, also a start", async () => {
  install();
  note("hold");
  served.startNow("mine/big");
  expect(await has(() => ran().length)).toBe(true);
  await served.close();
  expect(ran()).toEqual(["+big", "-big"]);
}, 20_000);
