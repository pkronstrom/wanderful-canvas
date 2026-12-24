// The data of somebody who used the version before there was a provider.toml, word for word as it wrote it. Keys are made up.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { asksOf, stateOf } from "../src/consent.ts";
import { ModelAccess } from "../src/engine/models.ts";
import { Plugins } from "../src/plugins.ts";
import { ModelServers } from "../src/services/model-servers.ts";
import { Services } from "../src/services/services.ts";
import { AppDb } from "../src/store/app-db.ts";
import { folders } from "./helpers.ts";

const path = process.env.PATH;
let base: string, home: string, bin: string, from: string;
const month = new Date().toISOString().slice(0, 7);
const ends: (() => unknown)[] = [];
beforeEach(() => {
  ({ base } = folders());
  home = process.env.WANDERFUL_HOME!;
  mkdirSync(home, { recursive: true });
  bin = join(base, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "llm"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "llm"), 0o755);
  process.env.PATH = `${bin}:${path}`;
  mkdirSync(join(base, "llm-box"));
  from = realpathSync(join(base, "llm-box"));
});
afterEach(async () => {
  for (const end of ends.splice(0).reverse()) await end();
  process.env.PATH = path;
  rmSync(base, { recursive: true, force: true });
});
const SMALL = { provider: "plugin:llm-box/small", modelId: "tiny-model" };
const SOUND = ["llm", "serve", "ear-v3", "--port", "8899"];
const OLD = JSON.stringify({
  api: 2, id: "llm-box", name: "Box", version: "0.2.0", description: "Models of my own.",
  attaches: [{ to: "models.serve", at: "http://127.0.0.1:8898/v1", start: "serve", models: [{ id: "Big-4bit", word: "big-4bit-mtp", name: "Big", context: 262144, thinks: true }, { id: "tiny-model", name: "Tiny", context: 131072, small: true }] }],
  wants: { serve: { program: "llm", words: ["serve", "{model}", "--port", "8898"], why: "Start it", learns: "nothing" } },
});
const NEW = (port = 8899) => `name = "Box"
[[server]]
url = "http://127.0.0.1:8898/v1"
start = ["llm", "serve", "{model}", "--port", "8898"]
[[server.model]]
id = "Big-4bit"
word = "big-4bit-mtp"
name = "Big"
does = "chat"
context = 262144
thinks = true
[[server.model]]
id = "tiny-model"
name = "Tiny"
does = "summaries"
context = 131072
[[server]]
url = "http://127.0.0.1:${port}/v1"
start = ["llm", "serve", "{model}", "--port", "${port}"]
[[server.model]]
id = "org/ear-0.6b"
word = "ear-v3"
name = "Ear"
does = "sound"
format = "ndjson"
`;
/** The files as they were. `chats`: also the folder with chat models was there, on and allowed. */
async function before(chats: boolean, more: object = {}) {
  const sound = { chosen: "box", yes: { box: { asks: JSON.stringify(["http://127.0.0.1:8899/v1", "", join(bin, "llm"), ...SOUND]) }, groq: { asks: JSON.stringify(["https://api.groq.com/openai/v1", "groq", ""]), hours: 3, own: true } }, used: { [month]: { "api.groq.com": 3600 } }, ...more };
  writeFileSync(join(home, "services.json"), JSON.stringify(sound, null, 2));
  writeFileSync(join(home, "auth.json"), JSON.stringify({ openai: { type: "oauth", access: "made-up", refresh: "made-up", expires: Date.now() + 9e10, accountId: "made-up" }, "service:api.groq.com": { type: "api_key", key: "made-up-groq" } }));
  // The six that come along, with every yes.
  const shelf = new Plugins();
  for (const id of ["diff", "geo-map", "github", "link-cards", "podcast", "video-transcript"]) {
    const offer = shelf.shelf().offers.find((one) => one.id === id)!;
    const { wants, agents } = asksOf(offer);
    shelf.install(id, { stamp: offer.stamp, yes: wants.map(({ name }) => name), no: [], ...(agents && { agents: true }) });
  }
  if (chats) {
    mkdirSync(join(home, "plugins/llm-box"));
    writeFileSync(join(home, "plugins/llm-box/plugin.json"), OLD);
    const all = JSON.parse(readFileSync(join(home, "plugins.json"), "utf8"));
    writeFileSync(join(home, "plugins.json"), JSON.stringify({ ...all, "llm-box": { from, enabled: true, wants: { serve: { on: true, at: join(bin, "llm") } }, types: {} } }, null, 2));
  }
  const db = await AppDb.open(home);
  await db.set("model", { provider: "openai", modelId: "gpt-6.2-sol", thinking: "medium" });
  await db.set("summaries", { on: true, models: {}, check: {}, levels: {}, all: SMALL });
  await db.close();
  return { sound: readFileSync(join(home, "services.json"), "utf8"), plugins: new Plugins().list().filter(({ id }) => id !== "llm-box").map(({ id, enabled, wants }) => [id, enabled, wants.map(({ on }) => on)]) };
}
/** As the app starts. */
async function open() {
  const db = await AppDb.open(home);
  const access = await ModelAccess.open(home, db);
  const plugins = new Plugins();
  const pool: ModelServers = new ModelServers(() => [...plugins.served(), ...services.served()], (all) => access.useServed(all, (one, signal) => pool.take(one, signal)));
  const services = new Services({ read: (host) => access.serviceKey(host), write: (host, key) => access.setServiceKey(host, key) }, undefined, pool, () => plugins.sounds());
  await services.tidy();
  pool.tidy();
  ends.push(async () => { await pool.close(); await db.close(); });
  return { access, plugins, services, pool };
}
const update = (text = NEW()) => {
  writeFileSync(join(from, "plugin.json"), JSON.stringify({ api: 2, id: "llm-box", name: "Box", version: "0.3.0", description: "Models of my own.", attaches: [{ to: "provider", file: "provider.toml" }] }));
  writeFileSync(join(from, "provider.toml"), text);
};

test("after the update everything stands, before the folder has its new form", async () => {
  const was = await before(true);
  const { access, plugins, services } = await open();
  const state = await access.state();
  expect(state.models.some(({ provider, modelId }) => provider === "openai" && modelId === "gpt-6.2-sol")).toBe(true);
  expect(state.signIn.providers.filter((one) => one.in).map(({ id, in: how }) => [id, how])).toEqual([["openai", "browser"], ["groq", "key"]]);
  // A conversation that names one of its models finds it, and summaries have theirs.
  expect([state.helpers.all, state.here.map(({ modelId }) => modelId)]).toEqual([SMALL, ["tiny-model"]]);
  expect(access.models.getModel("plugin:llm-box", "Big-4bit")?.name).toBe("Big");
  expect(plugins.served().map(({ key, line }) => [key, line.join(" ")])).toEqual([["llm-box/big-4bit-mtp", `${join(bin, "llm")} serve big-4bit-mtp --port 8898`], ["llm-box/tiny-model", ""]]);
  expect(stateOf(plugins.list().find(({ id }) => id === "llm-box")!)).toEqual({ says: "On" });
  expect(plugins.list().filter(({ serves }) => !serves).map(({ id, enabled, wants }) => [id, enabled, wants.map(({ on }) => on)])).toEqual(was.plugins);
  // The one for sound came along with the older version. It says that it is gone, and none takes its place.
  expect((await services.state()).gone).toBe(true);
  await expect(services.inUse()).rejects.toThrow("not there any more");
  // Hours and what was used stay, and so does the yes for own recordings.
  expect((await services.state()).services.find(({ id }) => id.startsWith("groq/"))).toMatchObject({ allowed: true, chosen: false, hours: 3, used: 1, hasKey: true });
  expect(services.about("groq").ownMayGo).toBe(true);
  // Another choice does not lose what is still unknown, and the old file stays as it was.
  services.limit("groq", 5);
  expect(readFileSync(join(home, "services.json"), "utf8")).toBe(was.sound);
  expect((await services.state()).gone).toBe(true);
});

test("the folder in its new form asks nothing again, neither for chats nor for sound", async () => {
  await before(true);
  const { plugins, services, pool, access } = await open();
  services.limit("groq", 5);
  update();
  plugins.add(from);
  pool.changed();
  const one = plugins.list().find(({ id }) => id === "llm-box")!;
  expect([one.version, one.wants.map(({ on }) => on), stateOf(one)]).toEqual(["0.3.0", [true, true], { says: "On" }]);
  expect(await services.inUse()).toMatchObject({ id: "plugin:llm-box/ear-v3", name: "Box", where: "mac" });
  // What was waiting for it goes on under its old name.
  expect(services.about("box")).toMatchObject({ outside: false, ownMayGo: true, by: "Box, org/ear-0.6b" });
  expect(services.served().map(({ key, line }) => [key, line.slice(1)])).toEqual([["plugin:llm-box/ear-v3", SOUND.slice(1)]]);
  expect((await access.state()).helpers.all).toEqual(SMALL);
  // Also after something was written, and after another start.
  services.limit("groq", 6);
  const next = await open();
  expect([(await next.services.inUse()).id, next.services.about("box").name]).toEqual(["plugin:llm-box/ear-v3", "Box"]);
  expect((await next.services.state()).services.find(({ id }) => id.startsWith("groq/"))).toMatchObject({ hours: 6, used: 1 });
});

test("without the folder from before, one question allows the chats, and sound is known by its line", async () => {
  await before(false);
  const { plugins, services } = await open();
  update();
  const added = plugins.add(from);
  expect([added.enabled, added.wants.map(({ on }) => on), asksOf(added).wants.map(({ program }) => program!.line)]).toEqual([false, [false, true], ["serve big-4bit-mtp --port 8898"]]);
  // Nothing of it runs before it is on.
  expect([plugins.served(), services.served()]).toEqual([[], []]);
  await expect(services.inUse()).rejects.toThrow("not allowed");
  plugins.allow("llm-box", { stamp: added.stamp, yes: asksOf(added).wants.map(({ name }) => name), no: [] });
  expect((await services.inUse()).id).toBe("plugin:llm-box/ear-v3");
  expect(plugins.served()).toHaveLength(2);
});

test("with another address, another word or another program, sound is asked again", async () => {
  await before(true);
  const { plugins, services } = await open();
  for (const text of [NEW(8897), NEW().replace('"ear-v3"', '"ear-v4"')]) {
    update(text);
    plugins.add(from);
    expect(plugins.list().find(({ id }) => id === "llm-box")!.wants.map(({ on }) => on)).toEqual([true, false]);
    await expect(services.inUse()).rejects.toThrow();
  }
  update();
  plugins.add(from);
  await services.inUse();
  services.settle();
  const other = join(base, "other");
  mkdirSync(other);
  writeFileSync(join(other, "llm"), "#!/bin/sh\n");
  chmodSync(join(other, "llm"), 0o755);
  process.env.PATH = `${other}:${process.env.PATH}`;
  await expect(services.inUse()).rejects.toThrow("not allowed");
  expect(plugins.served()).toEqual([]);
});

test("a no and a yes that was taken back stay so", async () => {
  await before(true);
  const { plugins, services } = await open();
  update();
  plugins.add(from);
  const ear = plugins.list().find(({ id }) => id === "llm-box")!.wants[1]!.name;
  plugins.choose("llm-box", { want: { name: ear, on: false } });
  plugins.add(from);
  expect(plugins.list().find(({ id }) => id === "llm-box")!.wants[1]).toMatchObject({ on: false, refused: true });
  await expect(services.inUse()).rejects.toThrow("not allowed");
  await services.forget("groq");
  expect((await services.state()).services.find(({ id }) => id.startsWith("groq/"))!.allowed).toBe(false);
});

test("choices for each provider are dropped, what counts for all chats stays, and the older version can read what is stored", async () => {
  await before(true);
  const judge = { provider: "openai", modelId: "gpt-6.2-sol", thinking: "high" as const };
  const old = { on: true, models: { openai: "gpt-6-luna" }, check: { openai: "gpt-6-luna" }, levels: { models: { openai: "high" }, check: { openai: "low" }, search: "medium" }, words: "Short, please." };
  const store = async (more: object) => { const db = await AppDb.open(home); await db.set("summaries", { ...old, ...more }); await db.close(); };
  await store({ all: SMALL, judge, search: "gpt-6.2-sol" });
  const { access } = await open();
  const { helpers } = await access.state();
  expect(helpers).toEqual({ on: true, words: "Short, please.", all: SMALL, judge, search: "gpt-6.2-sol", levels: { search: "medium" } });
  await access.setHelpers({ ...helpers, on: false });
  await ends.pop()!();
  const db = await AppDb.open(home);
  // The older version looks into `models` without asking whether it is there.
  expect(await db.setting<object>("summaries")).toEqual({ ...helpers, on: false, models: {} });
  await db.close();
  // A level for a web search without a model cannot be seen any more, so it does not count.
  await store({});
  expect((await (await open()).access.state()).helpers).toEqual({ on: true, words: "Short, please." });
});

test("the only sound model that is allowed, on this Mac, is used without a choice, until there is one, a stop or a second", async () => {
  await before(false);
  rmSync(join(home, "services.json"));
  update();
  const { plugins, services } = await open();
  const inUse = async () => (await services.state()).services.filter(({ chosen, allowed }) => chosen && allowed).map(({ id }) => id);
  const added = plugins.add(from);
  await expect(services.inUse()).rejects.toThrow("Nothing is chosen");
  plugins.allow("llm-box", { stamp: added.stamp, yes: asksOf(added).wants.map(({ name }) => name), no: [] });
  const ear = "plugin:llm-box/ear-v3";
  expect([await services.inUse(), await inUse()]).toMatchObject([{ id: ear, where: "mac" }, [ear]]);
  expect(services.about(ear)).toMatchObject({ outside: false, ownMayGo: true });
  // A choice of the user's counts first, also one that sends sound away.
  const ask = async (id: string) => (await services.state()).services.find((one) => one.id.startsWith(id))!;
  const groq = await ask("groq/");
  await services.use(groq.id, groq.asks);
  expect(await inUse()).toEqual([groq.id]);
  // With another one allowed, nobody is taken by itself. What is only allowed outside never is.
  await services.use(ear, (await ask(ear)).asks);
  await services.forget(ear);
  expect(await inUse()).toEqual([]);
  await expect(services.inUse()).rejects.toThrow("Nothing is chosen");
  // Stopped is stopped, although its folder still allows it.
  await services.forget(groq.id);
  expect(await inUse()).toEqual([]);
  await services.use(ear, (await ask(ear)).asks);
  expect(await inUse()).toEqual([ear]);
});

test("two sound models, or one that sends sound away, wait for a choice", async () => {
  await before(false);
  rmSync(join(home, "services.json"));
  const second = `[[server.model]]\nid = "org/ear-2"\nword = "ear-v4"\nname = "Ear 2"\ndoes = "sound"\n`;
  for (const [text, count] of [[NEW() + second, 2], [NEW(), 1], ['name = "Box"\n[[server]]\nurl = "https://hear.example/v1"\nkey = "hear"\n[[server.model]]\nid = "far"\nname = "Far"\ndoes = "sound"\n', 0]] as const) {
    update(text);
    const { plugins, services } = await open();
    const added = plugins.add(from);
    if (!added.enabled || asksOf(added).wants.length) plugins.allow("llm-box", { stamp: added.stamp, yes: added.wants.map(({ name }) => name), no: [] });
    if (count === 1) expect((await services.inUse()).id).toBe("plugin:llm-box/ear-v3");
    else await expect(services.inUse()).rejects.toThrow("Nothing is chosen");
  }
});
