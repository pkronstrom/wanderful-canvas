import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ModelAccess } from "../src/engine/models.ts";
import { readAnswer } from "../src/services/client.ts";
import { MODEL_TIMES as TIMES } from "../src/services/model-servers.ts";
import { listenersOf, readProvider, SAMPLE, whereOf } from "../src/services/provider.ts";
import { type Keys, Services } from "../src/services/services.ts";
import { CLIP, hearing } from "./fake-hearing.ts";
import { folders } from "./helpers.ts";

const [path, real, times] = [process.env.PATH, globalThis.fetch, { ...TIMES }];
let base: string, bin: string;
const kept = new Map<string, string>();
const keys: Keys = { read: async (host) => kept.get(host), write: async (host, key) => void (key ? kept.set(host, key) : kept.delete(host)) };
const servers: { stop(now: boolean): unknown }[] = [];
const all: Services[] = [];
beforeEach(() => {
  ({ base } = folders());
  bin = join(base, "bin");
  mkdirSync(bin);
  process.env.PATH = `${bin}:${path}`;
  kept.clear();
});
afterEach(async () => {
  for (const one of all.splice(0)) await one.pool.close();
  for (const one of servers.splice(0)) await one.stop(true);
  process.env.PATH = path;
  globalThis.fetch = real;
  Object.assign(TIMES, times);
  rmSync(base, { recursive: true, force: true });
});
const make = (name: string, script: string) => { writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`); chmodSync(join(bin, name), 0o755); };
const freePort = () => { const one = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() }); const { port } = one; one.stop(true); return port!; };
const services = (shipped: Record<string, string>) => { const one = new Services(keys, shipped); all.push(one); return one; };
const preset = (more: string) => `kind = "transcribe"\nname = "Mine"\napi = "openai"\nmodel = "m"\n${more}`;
const asks = async (one: Services, id: string) => (await one.state()).services.find((service) => service.id.startsWith(`${id}/`))!.asks;
/** The first form of a file, which goes on working. */
const readPreset = (text: string) => listenersOf(readProvider(text))[0]![1];
/** A service outside that is not really there. */
const outside = (answer: (request: Request) => Response | Promise<Response>) => { globalThis.fetch = (async (to: string, options: RequestInit) => (String(to).startsWith("https://hear.example/") ? answer(new Request(to, options)) : real(to, options))) as typeof fetch; };
const OUT = preset('url = "https://hear.example/v1"\nkey = "hear"\nprice = 0.5');
const has = async (limit: number, find: () => boolean) => { for (const end = Date.now() + limit; Date.now() < end; await Bun.sleep(30)) if (find()) return true; return false; };

test("the presets that come along, and the sample for an own one, can be read", async () => {
  const { services: found, broken } = await new Services(keys).state();
  expect(broken).toEqual([]);
  expect(found.map(({ id, where }) => [id, where]).sort()).toEqual([["groq/whisper-large-v3-turbo", "outside"], ["openai/gpt-transcribe", "outside"], ["openrouter/nvidia/parakeet-tdt-0.6b-v3", "outside"], ["openrouter/openai/gpt-transcribe", "outside"], ["openrouter/openai/whisper-large-v3-turbo", "outside"]]);
  expect(found.every((one) => !one.allowed && !one.chosen)).toBe(true);
  expect(readPreset(SAMPLE)).toMatchObject({ name: "My server", stop: "idle", format: "verbose_json" });
});

test("a preset is read strictly", () => {
  const local = 'url = "http://127.0.0.1:1/v1"\n';
  expect(readPreset(preset(`${local}start = ["hear-it", "--port", "1"]`)).start).toEqual(["hear-it", "--port", "1"]);
  const wrong: [string, string][] = [
    [`${local}prise = 1`, "“prise” is not known"], ["url = ", "no proper TOML"], ["", "“url” is missing"], ['url = "http://hear.example/v1"', "https://"], ['url = "ftp://127.0.0.1/"', "http:// or https://"],
    ['url = "https://name:word@hear.example/v1"', "no name"], ['url = "https://hear.example/v1?key=x"', "no name"], [`${local}price = "1"`, "“price” is a number"], [`${local}price = -1`, "“price”"], [`${local}stop = "maybe"`, "“stop”"],
    [`${local}start = "hear-it"`, "a list"], [`${local}start = []`, "a list"], [`${local}start = ["hear-it", 3]`, "“start”"], [`${local}start = ["sh", "-c", "x"]`, "runs whatever"], [`${local}start = ["/bin/bash", "x"]`, "runs whatever"], [`${local}start = ["python3.12", "x"]`, "runs whatever"], [`${local}start = ["env", "x"]`, "runs whatever"],
    [`${local}start = ["../hear-it"]`, "begins with the name"], [`${local}start = ["hear-it; rm"]`, "begins with the name"], [`${local}start = ["hear-it", "a\\u202eb"]`, "cannot be shown"],
    ['url = "https://hear.example/v1"\nstart = ["hear-it"]', "Only a server on this Mac"], [`${local}key = "x"`, "only sent over https"], ['url = "http://192.168.1.5/v1"\nstart = ["hear-it"]', "Only a server on this Mac"], [`${local}keys = "javascript:x"`, "https://"],
  ];
  for (const [more, problem] of wrong) expect(() => readPreset(preset(more))).toThrow(problem);
  expect(() => readPreset(preset(local).replace('"openai"', '"other"'))).toThrow("“api”");
});

test("only this Mac is this Mac", () => {
  for (const mac of ["http://127.0.0.1:1", "http://localhost:1/v1", "http://[::1]:1", "http://127.9.9.9"]) expect([mac, whereOf(mac)]).toEqual([mac, "mac"]);
  for (const home of ["http://192.168.1.5", "http://10.0.0.1", "http://server.local:80", "http://100.100.1.1"]) expect([home, whereOf(home)]).toEqual([home, "home"]);
  for (const outside of ["https://localhost.evil.example", "https://127.0.0.1.evil.example", "https://hear.example", "https://8.8.8.8"]) expect([outside, whereOf(outside)]).toEqual([outside, "outside"]);
});

test("answers with times, without them, in one piece and in lines", () => {
  expect(readAnswer(JSON.stringify({ text: "a b", segments: [{ start: 0, text: " a" }, { start: 2.5, text: "b " }] }))).toEqual([{ at: 0, text: "a" }, { at: 2.5, text: "b" }]);
  expect(readAnswer(JSON.stringify({ text: "a b", sentences: [{ start: 1, text: "a b" }] }))).toEqual([{ at: 1, text: "a b" }]);
  expect(readAnswer('{"text":"a "}\n{"text":"b"}\n')).toEqual([{ text: "a b" }]);
  expect(readAnswer('{"text":"a"}\n{"text":"a b","segments":[{"start":3,"text":"a b"}]}')).toEqual([{ at: 3, text: "a b" }]);
  expect(readAnswer('{"text":"  "}')).toEqual([]);
  for (const odd of ["", "<html>", "[]", "null", "{}", '{"text":3}', '{"segments":[1,null]}']) expect([odd, readAnswer(odd)]).toEqual([odd, undefined]);
});

test("a server is started with the words that were allowed, in a folder of its own, and ended after the work", async () => {
  const port = freePort();
  make("hear-it", `exec ${process.execPath} ${join(import.meta.dir, "fake-hearing.ts")} "$@"`);
  const mine = services({ mine: preset(`url = "http://127.0.0.1:${port}/v1"\nstart = ["hear-it", "${port}", "m", "${base}"]`) });
  const before = (await mine.state(true)).services[0]!;
  expect(before).toMatchObject({ line: `${join(bin, "hear-it")} ${port} m ${base}`, allowed: false, where: "mac" });
  expect(before.answers).toBeUndefined();
  // Not before the user said yes.
  await expect(mine.try("mine")).rejects.toThrow("not allowed");
  expect(existsSync(join(base, "ran.txt"))).toBe(false);
  await expect(mine.use("mine", "something else")).rejects.toThrow("changed in the meantime");
  await mine.use("mine", before.asks);
  TIMES.idle = 0.2;
  expect(await mine.try("mine")).toMatchObject({ heard: CLIP });
  expect(existsSync(join(process.env.WANDERFUL_HOME!, "models-running/mine%2Fm.folder/mine.txt"))).toBe(true);
  expect(await has(5000, () => !mine.pool.servers.running().length)).toBe(true);
  await Bun.sleep(200);
  expect(readFileSync(join(base, "ran.txt"), "utf8")).toBe("started\nended\n");
  expect(statSync(join(process.env.WANDERFUL_HOME!, "sound.json")).mode & 0o777).toBe(0o600);
}, 20_000);

test("one that was started before a crash is known again, and ended", async () => {
  const port = freePort();
  make("hear-it", `exec ${process.execPath} ${join(import.meta.dir, "fake-hearing.ts")} "$@"`);
  const shipped = { mine: preset(`url = "http://127.0.0.1:${port}/v1"\nstart = ["hear-it", "${port}", "m", "${base}"]`) };
  const first = services(shipped);
  await first.use("mine", await asks(first, "mine"));
  await first.try("mine");
  const next = services(shipped);
  expect(next.pool.servers.running()).toEqual(["mine/m"]);
  TIMES.idle = 0.1;
  next.pool.tidy();
  expect(await has(5000, () => !next.pool.servers.running().length)).toBe(true);
  await Bun.sleep(200);
  expect(readFileSync(join(base, "ran.txt"), "utf8")).toBe("started\nended\n");
}, 20_000);

test("a program that cannot start says why, and nothing is left", async () => {
  make("hear-it", "echo 'No such model'; exit 1");
  const mine = services({ mine: preset(`url = "http://127.0.0.1:${freePort()}/v1"\nstart = ["hear-it"]`) });
  await mine.use("mine", await asks(mine, "mine"));
  await expect(mine.try("mine")).rejects.toThrow("Mine did not start. It said: No such model");
  expect(mine.pool.servers.running()).toEqual([]);
});

test("one that was running already is used and left alone, and another program there gets no sound", async () => {
  let got = 0;
  let lists = ["m"];
  const server = hearing(0, { lists: () => lists, heard: () => { got++; return Response.json({ text: CLIP }); } });
  servers.push(server);
  make("hear-it", `echo x > ${join(base, "ran.txt")}`);
  const shipped = { mine: preset(`url = "http://127.0.0.1:${server.port}/v1"\nstart = ["hear-it"]`) };
  let mine = services(shipped);
  await mine.use("mine", await asks(mine, "mine"));
  expect((await mine.state(true)).services[0]!.answers).toBe("yes");
  // Its form should have times. It has none, so from now on the parts are short.
  expect(mine.about("mine").times).toBe(true);
  expect(await mine.try("mine")).toEqual({ heard: CLIP, times: false });
  expect(mine.about("mine").times).toBe(false);
  await mine.pool.close();
  mine = services(shipped);
  expect((await fetch(`http://127.0.0.1:${server.port}/v1/models`)).ok).toBe(true);
  expect(existsSync(join(base, "ran.txt"))).toBe(false);
  for (const others of [["other"], []]) {
    lists = others;
    expect((await mine.state(true)).services[0]!.answers).toBe("other");
    expect(await mine.try("mine")).toMatchObject({ other: expect.stringContaining("does not say that it has the model m") });
  }
  expect(got).toBe(1);
  await mine.trust("mine");
  expect(await mine.try("mine")).toMatchObject({ heard: CLIP });
  // It says something else about itself now, so the yes is over.
  lists = ["third"];
  expect(await mine.try("mine")).toHaveProperty("other");
  expect(got).toBe(2);
});

test("something that is no such server is not talked to", async () => {
  const other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("hello") });
  servers.push(other);
  make("hear-it", "true");
  const mine = services({ mine: preset(`url = "http://127.0.0.1:${other.port}/v1"\nstart = ["hear-it"]`) });
  await mine.use("mine", await asks(mine, "mine"));
  await expect(mine.try("mine")).rejects.toThrow("Another program is at");
});

test("any change of what was allowed asks again: words, place, address", async () => {
  const text = (word: string, port = 1) => preset(`url = "http://127.0.0.1:${port}/v1"\nstart = ["hear-it", "${word}"]`);
  make("hear-it", "true");
  const before = services({ mine: text("a") });
  await before.use("mine", await asks(before, "mine"));
  expect((await before.state()).services[0]).toMatchObject({ allowed: true, chosen: true });
  for (const changed of [text("b"), text("a", 2)]) {
    const next = services({ mine: changed });
    expect((await next.state()).services[0]!.allowed).toBe(false);
    expect(() => next.about("mine")).toThrow("not allowed");
  }
  // A better name or price asks nothing.
  expect((await services({ mine: `${text("a")}\nprice = 1`.replace('"Mine"', '"Better"') }).state()).services[0]!.allowed).toBe(true);
  // The same name, somewhere else.
  const second = join(base, "second");
  mkdirSync(second);
  writeFileSync(join(second, "hear-it"), "#!/bin/sh\n");
  chmodSync(join(second, "hear-it"), 0o755);
  process.env.PATH = `${second}:${process.env.PATH}`;
  expect((await before.state()).services[0]!.allowed).toBe(false);
  // A name that only leads to a shell is not there at all.
  rmSync(join(second, "hear-it"));
  symlinkSync("/bin/bash", join(second, "hear-it"));
  expect((await before.state()).services[0]!.missing).toBe("hear-it");
});

test("outside: a key goes only to its own host, and a limit for the month stops it", async () => {
  const seen: (string | null)[] = [];
  outside((request) => { seen.push(request.headers.get("authorization")); return Response.json({ text: CLIP }); });
  const mine = services({ out: OUT });
  await expect(mine.use("out", await asks(mine, "out"))).rejects.toThrow("needs a key");
  await mine.use("out", await asks(mine, "out"), "secret-key");
  expect([...kept]).toEqual([["hear.example", "secret-key"]]);
  expect(readFileSync(join(process.env.WANDERFUL_HOME!, "sound.json"), "utf8")).not.toContain("secret-key");
  expect(JSON.stringify(await mine.state())).not.toContain("secret-key");
  expect(await mine.try("out")).toMatchObject({ heard: CLIP });
  expect(seen).toEqual(["Bearer secret-key"]);
  expect((await mine.state()).services[0]).toMatchObject({ hours: 10, used: 5 / 3600, where: "outside" });
  expect(() => mine.fits("out", 11 * 3600)).toThrow("This needs 11.0 hours, and 10.0 hours are left of the 10 hours");
  mine.limit("out", 0);
  await expect(mine.try("out")).rejects.toThrow("0 minutes are left");
  expect(seen).toHaveLength(1);
  // The same name of a key, but another address: that one has none.
  const evil = services({ out: OUT.replace("hear.example", "evil.example") });
  expect((await evil.state()).services[0]).toMatchObject({ hasKey: false, allowed: false });
  await mine.forget("out");
  expect(kept.size).toBe(0);
});

test("outside: what went wrong, without the key in it, and what failed costs nothing of the limit", async () => {
  let answer = () => new Response(null);
  outside(() => answer());
  const mine = services({ out: OUT });
  await mine.use("out", await asks(mine, "out"), "secret-key");
  const cases: [() => Response, string][] = [
    [() => Response.json({ error: { message: "Incorrect: secret-key" } }, { status: 401 }), "does not accept the key"], [() => new Response("", { status: 429 }), "too much at once"], [() => new Response("", { status: 500 }), "did not work (500)"],
    [() => Response.json({ error: { message: "No model for secret-key" } }, { status: 404 }), "(404). No model for …"], [() => new Response("", { status: 413 }), "too large"], [() => new Response("<html>"), "not the text of a sound"], [() => Response.json({ text: "Something else" }), "heard something else"],
  ];
  for (const [next, problem] of cases) {
    answer = next;
    const error = await mine.try("out").then(() => "", (error: Error) => error.message);
    expect(error).toContain(problem);
    expect(error).not.toContain("secret-key");
  }
  expect((await mine.state()).services[0]!.used! * 3600).toBeCloseTo(5);
  // Nobody knows whether that one cost something.
  globalThis.fetch = (async () => { throw new Error("gone"); }) as unknown as typeof fetch;
  await expect(mine.try("out")).rejects.toThrow("did not answer");
  expect((await mine.state()).services[0]!.used! * 3600).toBeCloseTo(10);
});

test("own presets are files in the folder of the app, and a broken one says why", async () => {
  const mine = services({});
  const id = mine.add(SAMPLE);
  const dir = join(process.env.WANDERFUL_HOME!, "services");
  expect([id, existsSync(join(dir, "my-server.toml"))]).toEqual(["own/my-server", true]);
  writeFileSync(join(dir, "bad.toml"), "kind = 3");
  symlinkSync("/etc/hosts", join(dir, "link.toml"));
  const state = await mine.state();
  expect(state.services.map((one) => one.id)).toEqual(["own/my-server/whisper-large-v3"]);
  expect(state.broken.map((one) => one.file)).toEqual(["bad.toml", "link.toml"]);
  expect(() => mine.add("nothing")).toThrow();
  await expect(mine.remove("my-models")).rejects.toThrow("Only own");
  await expect(mine.remove("own/../../x")).rejects.toThrow("Only own");
  await mine.remove(id);
  expect((await mine.state()).services).toEqual([]);
});

test("the key for models counts for services at the same host only, and a sign-in with a browser never", async () => {
  const ask = (async () => new Response("{}")) as unknown as typeof fetch;
  const settings = { setting: async () => undefined, set: async () => {} };
  const dir = process.env.WANDERFUL_HOME!;
  const access = await ModelAccess.open(dir, settings, ask);
  await access.setKey("openai", "for-models");
  expect([await access.serviceKey("api.openai.com"), await access.serviceKey("api.groq.com")]).toEqual(["for-models", undefined]);
  await access.setServiceKey("api.openai.com", "for-sound");
  expect(await access.serviceKey("api.openai.com")).toBe("for-sound");
  await access.setServiceKey("api.openai.com", undefined);
  expect(await access.serviceKey("api.openai.com")).toBe("for-models");
  writeFileSync(join(dir, "auth.json"), JSON.stringify({ openai: { type: "oauth", access: "a", refresh: "b", expires: 1 } }));
  expect(await access.serviceKey("api.openai.com")).toBeUndefined();
  expect((await access.state()).signIn.providers.find((one) => one.id === "openai")!.in).toBe("browser");
});

test("OpenRouter hears with the key of its account, in the form that its documentation has", async () => {
  const sent: [string, string | null, Record<string, unknown>][] = [];
  globalThis.fetch = (async (to: string, options: RequestInit) => {
    const form = options.body as FormData;
    sent.push([String(to), new Headers(options.headers).get("authorization"), { model: form.get("model"), format: form.get("response_format"), file: form.get("file") instanceof File, redirect: options.redirect }]);
    return Response.json({ text: CLIP, segments: [{ start: 0.2, end: 4.8, text: CLIP }], usage: { cost: 0.0001 } });
  }) as typeof fetch;
  const access = await ModelAccess.open(process.env.WANDERFUL_HOME!, { setting: async () => undefined, set: async () => {} }, (async () => new Response("{}")) as unknown as typeof fetch);
  await access.setKey("openrouter", "made-up");
  const mine = new Services({ read: (host) => access.serviceKey(host), write: (host, key) => access.setServiceKey(host, key) });
  const one = (await mine.state()).services.find(({ id }) => id === "openrouter/openai/whisper-large-v3-turbo")!;
  expect(one).toMatchObject({ hasKey: true, allowed: false });
  await mine.use(one.id, one.asks);
  expect(await mine.try(one.id)).toEqual({ heard: CLIP, times: true });
  expect(sent).toEqual([["https://openrouter.ai/api/v1/audio/transcriptions", "Bearer made-up", { model: "openai/whisper-large-v3-turbo", format: "verbose_json", file: true, redirect: "error" }]]);
  // Another of its models is a choice of its own, and no more sound is no reason to end the chats.
  expect((await mine.state()).services.filter(({ chosen }) => chosen)).toHaveLength(1);
  await mine.forget(one.id);
  expect(await access.serviceKey("openrouter.ai")).toBe("made-up");
});
