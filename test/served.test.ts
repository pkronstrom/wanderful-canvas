import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { summarise } from "../src/engine/summary.ts";
import { ModelAccess } from "../src/engine/models.ts";
import { readManifest } from "../src/manifest.ts";
import { Plugins } from "../src/plugins.ts";
import { MODEL_TIMES, ModelServers } from "../src/services/model-servers.ts";
import { Services } from "../src/services/services.ts";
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

type Model = { id: string; name: string; does?: string; word?: string; context?: unknown; thinks?: boolean; price?: number };
type Wanted = { url?: string; start?: string[]; models?: Model[]; more?: string };
/** A provider.toml. What JSON writes for words and lists is TOML too. */
const provider = ({ url = `http://127.0.0.1:${port}/v1`, start = ["serve-it", "{model}", String(port), base], models = [{ id: "big", name: "Big", context: 100_000, thinks: true }, { id: "small", name: "Small", context: 8000 }], more = "" }: Wanted = {}) =>
  `name = "Mine"\n[[server]]\nurl = ${JSON.stringify(url)}\n${start.length ? `start = ${JSON.stringify(start)}\n` : ""}${more}${models.map((one) => `\n[[server.model]]\n${Object.entries({ does: "chat", ...one }).filter(([, value]) => value !== undefined).map(([name, value]) => `${name} = ${JSON.stringify(value)}`).join("\n")}\n`).join("")}`;
const manifest = { api: 2, id: "mine", name: "Mine", version: "1", description: "Models of my own.", attaches: [{ to: "provider", file: "provider.toml" }] };
const install = (on = true, wanted: Wanted = {}) => {
  mkdirSync(join(base, "from"), { recursive: true });
  writeFileSync(join(base, "from/plugin.json"), JSON.stringify(manifest));
  writeFileSync(join(base, "from/provider.toml"), provider(wanted));
  plugins.add(join(base, "from"));
  if (on) allow();
  served.changed();
};
const allow = () => {
  plugins.choose("mine", { enabled: true });
  for (const { name } of plugins.list()[0]!.wants) plugins.choose("mine", { want: { name, on: true } });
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

test("a provider is data in one file, read strictly, and asks for nothing but its lines", () => {
  const read = (wanted: Wanted = {}, whole: object = {}) => readManifest(JSON.stringify({ ...manifest, ...whole }), false, () => provider(wanted));
  const made = read();
  expect(Object.values(made.wants)).toMatchObject([{ program: "serve-it", words: ["big", String(port), base] }, { program: "serve-it", words: ["small", String(port), base] }]);
  const one: Model = { id: "a/b:c", name: "A", word: "a", context: 8000 };
  expect(Object.keys(read({ models: [one], start: ["serve-it"] }).wants)).toHaveLength(1);
  for (const url of ["http://192.168.1.5:80/v1", "https://my.example/v1", "http://127.0.0.1/v1"]) expect(() => read({ url, start: url.includes("127") ? undefined : [] })).toThrow("need a server on this Mac, with a port");
  const wrong: [Wanted, string][] = [
    [{ models: [] }, "“model” is missing"], [{ models: [{ ...one, word: undefined }] }, "“word”"], [{ models: [{ ...one, word: "--all" }] }, "“word”"], [{ models: [{ ...one, context: 0 }] }, "“context”"], [{ models: [{ ...one, context: undefined }] }, "“context”"],
    [{ models: [one, one] }, "twice"], [{ models: [{ ...one, name: "a\u202eb" }] }, "“name”"], [{ start: ["serve-it", "{model}", "{port}"] }, "Only {model}"], [{ start: ["{model}"] }, "begins with the name"],
    [{ start: ["serve-it"] }, "does not say which model"], [{ start: ["bash", "{model}"] }, "runs whatever"], [{ start: ["/bin/serve-it", "{model}"] }, "not with where it is"], [{ start: [] }, "“start”"],
    [{ models: [{ ...one, does: "judging" }] }, "“does”"], [{ models: [{ ...one, does: "summaries" }] }, "stands beside one for chats"], [{ more: 'token = "x"\n' }, "“token” is not known"], [{ more: 'key = "x"\n' }, "only sent over https"],
  ];
  for (const [wanted, problem] of wrong) expect(() => read(wanted)).toThrow(problem);
  expect(() => read({}, { wants: { other: { program: "x", words: [], why: "x", learns: "x" } } })).toThrow("no “wants”");
  expect(() => read({}, { attaches: [...manifest.attaches, { to: "file.view", run: "a.js", for: [".x"] }] })).toThrow("nothing else");
  expect(() => read({}, { attaches: [{ to: "provider", file: "../provider.toml" }] })).toThrow("own folder");
});

test("the models are listed only while the provider is on and their line is allowed", async () => {
  const names = async () => (await access.state()).models.map(({ provider, from, name, served }) => [provider, from, name, served]);
  install(false);
  expect(await names()).toEqual([]);
  plugins.choose("mine", { enabled: true });
  served.changed();
  expect(await names()).toEqual([]);
  // Each by itself.
  plugins.choose("mine", { want: { name: plugins.list()[0]!.wants[1]!.name, on: true } });
  served.changed();
  expect((await names()).map(([, , name]) => name)).toEqual(["Small"]);
  allow();
  served.changed();
  expect(await names()).toEqual([["plugin:mine", expect.stringMatching(/^On this/), "Big", true], ["plugin:mine", expect.stringMatching(/^On this/), "Small", true]]);
  // What is new waits for a yes, and all else stays. Another address is new too.
  install(false, { models: [{ id: "big", name: "Big", context: 100_000 }, { id: "other", name: "Other", context: 8000 }] });
  expect((await names()).map(([, , name]) => name)).toEqual(["Big"]);
  expect(plugins.list()[0]!).toMatchObject({ enabled: true, wants: [{ on: true }, { on: false }] });
  install(false, { url: "http://127.0.0.1:1/v1" });
  expect(await names()).toEqual([]);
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
  const models = [{ id: "big", name: "Big", context: 100_000 }, { id: "other", name: "Other", context: 8000 }, { id: "org/tiny", name: "Tiny", context: 8000, does: "summaries" }];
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
  expect(await has(async () => { const one = (await served.state()).at(-1)!; return one.answering && one.now === "off"; })).toBe(true);
  // What Settings says and offers: this one writes, and the other model would take the place of the one that runs.
  expect(await served.state()).toMatchObject([{ now: "running" }, { now: "off", swaps: true }, { now: "off", small: true }]);
  expect(() => served.startNow("mine/other")).toThrow("until a summary is written");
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

const isThere = (pid: number) => { try { return process.kill(pid, 0); } catch { return false; } };
/** A server whose program started the real one and then died alone. Gives the pid of the real one, which goes on. */
const orphan = async () => {
  make(`exec ${process.execPath} ${join(import.meta.dir, "fake-launcher.ts")} "$@"`);
  install();
  served.startNow("mine/big");
  expect(await has(async () => (await served.state())[0]!.now === "running")).toBe(true);
  const [first, real] = JSON.parse(readFileSync(join(base, "pids.json"), "utf8")) as [number, number];
  process.kill(first, "SIGKILL");
  expect(await has(() => !isThere(first))).toBe(true);
  expect(isThere(real)).toBe(true);
  return real;
};
test("a server whose starter died is still ours: it is stopped by the user, for another model, and after a restart", async () => {
  for (const how of ["user", "swap", "restart"]) {
    served = open();
    const real = await orphan();
    try {
      expect((await served.state())[0]!.now).toBe("running");
      if (how === "user") await served.stopNow("mine/big");
      if (how === "swap") {
        served.startNow("mine/small");
        expect(await has(async () => (await served.state())[1]!.now === "running")).toBe(true);
        await served.stopNow("mine/small");
      }
      if (how === "restart") {
        more.length = 0;
        MODEL_TIMES.idle = 0.2;
        served = open();
        served.tidy();
      }
      expect(await has(() => !isThere(real))).toBe(true);
      expect(served.servers.running()).toEqual([]);
    } finally {
      if (isThere(real)) process.kill(real, "SIGKILL");
    }
  }
}, 40_000);

test("a process with the number of one that we knew, but another start, is left alone", async () => {
  const real = await orphan();
  const file = join(process.env.WANDERFUL_HOME!, "models-running/mine%2Fbig.pid");
  try {
    const known = readFileSync(file, "utf8");
    expect(known).toContain(`\n${real} `);
    writeFileSync(file, known.replace(new RegExp(`^${real} .*$`, "m"), `${real} Mon Jan 1 00:00:00 2024`));
    await served.servers.stop("mine/big");
    expect(isThere(real)).toBe(true);
    expect(served.servers.running()).toEqual([]);
  } finally {
    process.kill(real, "SIGKILL");
  }
}, 20_000);

test("everything ends with the app, also a start", async () => {
  install();
  note("hold");
  served.startNow("mine/big");
  expect(await has(() => ran().length)).toBe(true);
  await served.close();
  expect(ran()).toEqual(["+big", "-big"]);
}, 20_000);

test("sound is in the same pool: it takes its turn at an address, and cuts off nobody", async () => {
  const [chat, sound] = [{ id: "big", name: "Big", context: 100_000 }, { id: "ear", name: "Ear", does: "sound" }];
  install(true, { models: [chat, sound] });
  const services: Services = new Services({ read: async () => undefined, write: async () => {} }, {}, served, () => plugins.sounds());
  await served.close();
  served = new ModelServers(() => [...plugins.served(), ...services.served()], (all) => access.useServed(all, (model, signal) => served.take(model, signal)));
  more.push(served);
  const all = new Services({ read: async () => undefined, write: async () => {} }, {}, served, () => plugins.sounds());
  served.changed();
  // No conversation can pick it.
  expect((await access.state()).models.map(({ modelId }) => modelId)).toEqual(["big"]);
  const p = await project();
  await p.use("big");
  await p.ask("slow please");
  expect(await has(() => p.text() === "I am big")).toBe(true);
  const [one] = (await all.state()).services;
  expect(one).toMatchObject({ id: "plugin:mine/ear", title: "Ear", where: "mac", allowed: true, chosen: true });
  await all.use(one!.id, one!.asks);
  const heard = all.try("plugin:mine/ear");
  heard.catch(() => {});
  await Bun.sleep(300);
  expect(ran()).toEqual(["+big"]);
  note("go");
  // The pretend server hears nothing, but by then it was started, and only after the answer.
  await expect(heard).rejects.toThrow("did not take the sound");
  expect(p.last().state).toBe("finished");
  expect(ran()).toEqual(["+big", "-big", "+ear"]);
  // Without its yes it is gone, and its server ends.
  plugins.choose("mine", { want: { name: plugins.list()[0]!.wants[1]!.name, on: false } });
  served.changed();
  expect(await has(() => ran().includes("-ear"))).toBe(true);
  await expect(all.try("plugin:mine/ear")).rejects.toThrow("not allowed");
  await p.project.close();
}, 30_000);
