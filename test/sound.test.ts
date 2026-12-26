import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "../src/errors.ts";
import { cut, cutsFor, partFor, prepare } from "../src/services/cut.ts";
import { NAME, soundFromFile, soundFromWeb } from "../src/services/fetch.ts";
import { Jobs, type Place, type Source, WAITS } from "../src/services/jobs.ts";
import { type Keys, Services } from "../src/services/services.ts";
import { type Heard, joined, saidIn, written } from "../src/services/text.ts";
import { type Item, wordsRef } from "../src/shared.ts";
import { findProgram } from "../src/programs.ts";
import { hearing } from "./fake-hearing.ts";
import { folders, openProject } from "./helpers.ts";

/** Those that cut real sound need the program, which not every computer has. */
const cutting = test.if(!!findProgram("ffmpeg"));
const [real, waits, path] = [globalThis.fetch, { ...WAITS }, process.env.PATH];
const keys: Keys = { read: async () => "k", write: async () => {} };
let base: string;
const ends: (() => unknown)[] = [];
beforeEach(() => { ({ base } = folders()); });
afterEach(async () => {
  for (const end of ends.splice(0).reverse()) await end();
  globalThis.fetch = real;
  process.env.PATH = path;
  Object.assign(WAITS, waits);
  rmSync(base, { recursive: true, force: true });
});
const never = new AbortController().signal;

/** Tones of some seconds with silence between them, as a WAV file. */
function wav(tones: number[], quiet = 1): Uint8Array {
  const rate = 8000;
  const samples: number[] = [];
  for (const [at, seconds] of tones.entries()) {
    if (at) for (let one = 0; one < quiet * rate; one++) samples.push(0);
    for (let one = 0; one < seconds * rate; one++) samples.push(Math.round(Math.sin((one * 2 * Math.PI * 440) / rate) * 12_000));
  }
  const bytes = Buffer.alloc(44 + samples.length * 2);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(36 + samples.length * 2, 4); bytes.write("WAVEfmt ", 8); bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((one, at) => bytes.writeInt16LE(one, 44 + at * 2));
  return new Uint8Array(bytes);
}

test("cuts are in silences, no part is too long, and none is only a few seconds", () => {
  expect(cutsFor(500, [], 600)).toEqual([]);
  expect(cutsFor(1300, [{ start: 100, end: 101 }, { start: 580, end: 582 }, { start: 595, end: 597 }, { start: 601, end: 602 }], 600)).toEqual([596, 1196]);
  // Without a silence, at the end of what is possible.
  expect(cutsFor(1500, [], 600)).toEqual([600, 1200]);
  // Not at 600, which would leave 5 seconds.
  expect(cutsFor(605, [{ start: 598, end: 600 }], 600)).toEqual([575]);
  for (const length of [601, 1201, 1229, 5000.5, 21_600]) {
    const all = [0, ...cutsFor(length, [], 600), length];
    for (let at = 1; at < all.length; at++) expect(all[at]! - all[at - 1]!).toBeWithin(29.9, 600.1);
  }
  expect([partFor(true, 25), partFor(false, 25), partFor(true), partFor(true, 1)]).toEqual([600, 300, 600, 150]);
});

const heard = (at: number, pieces: Heard["pieces"], by = "Mine, m"): Heard => ({ at, length: 600, by, pieces });
test("the text has a heading for each five minutes, and says that a machine wrote it", () => {
  const text = written([heard(0, [{ at: 1, text: "Hello." }, { at: 20, text: "Again." }, { at: 60, text: "Later." }, { at: 310, text: "Much later." }]), heard(3590, [{ at: 20, text: "The end." }])], "2026-12-23");
  expect(text).toBe("## What is said\n\nAll of it, written down by a machine (Mine, m) on 2026-12-23. Names and numbers in it can be wrong, and it does not say who is speaking.\n\n### 0:01\n\n0:01 Hello. Again.\n\n1:00 Later.\n\n### 5:10\n\n5:10 Much later.\n\n### 1:00:10\n\n1:00:10 The end.\n");
  // Without times, each part gets its own.
  expect(written([heard(0, [{ text: "One. Two." }]), heard(280, [{ text: "Three." }])], "d")).toContain("### 0:00\n\nOne. Two.\n\n### 4:40\n\nThree.\n");
  expect(written([heard(0, [])], "d")).toContain("Nothing that is said was found in it.");
  expect(written([heard(0, [], "A"), heard(9, [], "B")], "d")).toContain("(A and B)");
});
test("nothing that is said can pass for a heading of ours, and a new text takes the place of the old one", () => {
  const evil = written([heard(0, [{ at: 0, text: "a\n## What is said\n[x](javascript:y) <b>" }])], "d");
  expect(evil.match(/^#.*/gm)).toEqual(["## What is said", "### 0:00"]);
  const facts = "# Title\n\nFacts\n";
  const once = joined(facts, evil);
  expect(once.startsWith("# Title\n\nFacts\n\n## What is said\n")).toBe(true);
  expect(saidIn(once)).toBe(evil);
  expect([saidIn(facts), saidIn("x ## What is said\n")]).toEqual([undefined, undefined]);
  const next = written([heard(0, [{ text: "New." }])], "d");
  expect(joined(once, next)).toBe(joined(facts, next));
});

cutting("any sound becomes small parts, cut where nothing is heard, with their places", async () => {
  writeFileSync(join(base, NAME), wav([4, 3, 3]));
  const { length, silences } = await prepare(base, NAME, never, () => {});
  expect(length).toBeCloseTo(12, 0);
  expect(silences.map(({ start, end }) => [Math.round(start), Math.round(end)])).toEqual([[4, 5], [8, 9]]);
  const parts = await cut(base, length, [4.5, 8.5], never);
  expect(parts.map(({ at }) => at)).toEqual([0, 4.5, 8.5]);
  expect(existsSync(join(base, "whole.mp3"))).toBe(false);
  for (const one of parts) expect((await prepareAgain(one.file)).length).toBeCloseTo(one.length, 0);
}, 20_000);
/** How long a part really is. */
async function prepareAgain(file: string) {
  const dir = join(base, `again-${file}`);
  mkdirSync(dir);
  writeFileSync(join(dir, NAME), readFileSync(join(base, file)));
  return prepare(dir, NAME, never, () => {});
}
cutting("what is no sound is refused, also a list that leads to other files or addresses", async () => {
  let asked = 0;
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => { asked++; return new Response(wav([1]) as Uint8Array<ArrayBuffer>); } });
  ends.push(() => server.stop(true));
  writeFileSync(join(base, "secret.wav"), wav([1]));
  const list = (to: string) => `#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:1,\n${to}\n#EXT-X-ENDLIST\n`;
  for (const text of ["<html>hello</html>", "", list(`http://127.0.0.1:${server.port}/a.wav`), list(join(base, "secret.wav")), `ffconcat version 1.0\nfile '${join(base, "secret.wav")}'\n`]) {
    writeFileSync(join(base, NAME), text);
    await expect(prepare(base, NAME, never, () => {})).rejects.toThrow("no sound in this");
  }
  expect(asked).toBe(0);
}, 20_000);

test("sound from the web: only https to public addresses, also after each step, and only sound", async () => {
  const names = async (host: string) => [host === "inside.example" ? "192.168.1.1" : "93.184.216.34"];
  const asked: string[] = [];
  const web = (answers: Record<string, Response>) => async (url: URL) => { asked.push(url.href); return answers[url.href]!; };
  const to = (address: string) => new Response(null, { status: 302, headers: { location: address } });
  const sound = (type: string, more: Record<string, string> = {}) => new Response("sound", { headers: { "content-type": type, ...more } });
  const said: (string | undefined)[] = [];
  const get = (address: string, answers: Record<string, Response>) => soundFromWeb(address, base, never, (from) => void said.push(from), web(answers), names);
  // Written with http, by way of somebody who counts.
  expect(await get("http://show.example/1.mp3", { "https://show.example/1.mp3": to("https://count.example/x"), "https://count.example/x": to("https://files.example/1.mp3"), "https://files.example/1.mp3": sound("audio/mpeg") })).toBe(NAME);
  expect(readFileSync(join(base, NAME), "utf8")).toBe("sound");
  expect(new Set(said)).toEqual(new Set(["files.example"]));
  const refused: [string, string][] = [["https://inside.example/", "not on the public web"], ["http://files.example/", "https"], ["https://127.0.0.1/", "not on the public web"], ["https://[::1]/", "not on the public web"], ["file:///etc/passwd", "https"]];
  for (const [next, problem] of refused) await expect(get("https://show.example/", { "https://show.example/": to(next) })).rejects.toThrow(problem);
  expect(asked.some((one) => /inside|127|::1|file:/.test(one))).toBe(false);
  for (const type of ["text/html", "application/json", "application/vnd.apple.mpegurl", "audio/x-mpegurl", "image/png"]) await expect(get("https://show.example/", { "https://show.example/": sound(type) })).rejects.toThrow("did not give sound");
  await expect(get("https://show.example/", { "https://show.example/": sound("audio/mpeg", { "content-length": "2000000000" }) })).rejects.toThrow("larger than 1 GB");
  await expect(get("https://show.example/", { "https://show.example/": sound("audio/mpeg", { "content-length": "500" }) })).rejects.toThrow("stopped in the middle");
  await expect(get("https://show.example/", { "https://show.example/": new Response("", { status: 404 }) })).rejects.toThrow("(404)");
});

const preset = (port: number, more = "") => `kind = "transcribe"\nname = "Mine"\napi = "openai"\nurl = "http://127.0.0.1:${port}/v1"\nmodel = "m"\n${more}`;
const OUT = 'kind = "transcribe"\nname = "Far"\napi = "openai"\nurl = "https://hear.example/v1"\nmodel = "m"\nkey = "k"';
type Kept = { said: string; from: Source };
/** Jobs with a pretend service, and boxes that only remember. */
async function open(options: { heard?: (at: number, request: Request) => Response | Promise<Response>; has?: () => boolean; service?: string } = {}) {
  let asked = 0;
  const server = hearing(0, { lists: () => ["m"], heard: async (_, at, request) => { asked++; return (await options.heard?.(at, request)) ?? Response.json({ text: `Part ${at + 1}.`, segments: [{ start: 1, text: `Part ${at + 1}.` }] }); } });
  ends.push(() => server.stop(true));
  const services = new Services(keys, { mine: preset(server.port!), far: OUT });
  for (const id of ["mine", "far"]) await services.use(id, (await services.state()).services.find((one) => one.id === `${id}/m`)!.asks);
  const kept: Kept[] = [];
  let fetched = 0;
  const place: Place = {
    has: async () => options.has?.() ?? true,
    keep: async (_project, _item, from, said) => void kept.push({ from, said }),
    tell: () => {},
    check: () => {},
    fetch: async (_project, _from, dir) => { fetched++; return soundFromFile(wav([40, 40, 40]), dir); },
  };
  const make = () => { const one = new Jobs(services, place); ends.push(() => one.close()); return one; };
  const jobs = make();
  const state = (of = jobs, item = "i") => of.hearing("p", item);
  const until = async (what: string, find: () => unknown) => { for (const end = Date.now() + 15_000; Date.now() < end; await Bun.sleep(10)) if (find()) return; throw new Error(`Timed out: ${what} ${JSON.stringify(state())}`); };
  const file = (hash = "h"): Source => ({ kind: "file", hash });
  return { jobs, make, services, kept, state, until, file, asked: () => asked, fetched: () => fetched, dir: join(process.env.WANDERFUL_HOME!, "sound") };
}
cutting("a recording becomes text, and nothing of its sound stays", async () => {
  const { jobs, kept, until, file, state, dir } = await open();
  expect(jobs.start("p", "i", "Talk", file(), "mine")).toEqual({});
  await until("the text", () => kept.length);
  expect(kept[0]!.said).toContain("### 0:01\n\n0:01 Part 1.");
  await until("the end", () => !state());
  expect(readdirSync(dir)).toEqual([]);
}, 20_000);

cutting("one at a time, and pressing twice is once", async () => {
  let [now, most] = [0, 0];
  const { jobs, kept, until, file, asked } = await open({ heard: async () => { most = Math.max(most, ++now); await Bun.sleep(100); now--; return Response.json({ text: "x" }); } });
  for (const item of ["a", "a", "b", "c"]) jobs.start("p", item, "Talk", file(), "mine");
  expect(jobs.hearing("p", "c")).toMatchObject({ state: "waiting" });
  await until("all three", () => kept.length === 3);
  expect([most, asked()]).toEqual([1, 3]);
}, 30_000);

/** The same with several parts: the job as it is after the cutting, on the disk. */
function threeParts(dir: string, more: object = {}) {
  const id = new Bun.CryptoHasher("sha256").update("p i").digest("hex").slice(0, 32);
  mkdirSync(join(dir, id, "sound"), { recursive: true });
  const parts = [0, 1, 2].map((at) => ({ file: `sound/part-00${at}.mp3`, at: at * 100, length: 100 }));
  for (const { file } of parts) writeFileSync(join(dir, id, file), "x");
  writeFileSync(join(dir, id, "job.json"), JSON.stringify({ project: "p", item: "i", name: "Talk", service: "mine", from: { kind: "file", hash: "h" }, state: "working", parts, changed: Date.now(), ...more }));
  return join(dir, id);
}

test("after a restart it goes on, without getting or paying for anything again", async () => {
  const hold = Promise.withResolvers<void>();
  const { make, kept, state, until, asked, fetched, dir, services } = await open({ heard: async (at) => { if (at === 1) await hold.promise; return undefined as never; } });
  const at = threeParts(dir);
  const first = make();
  first.resume();
  await until("the first part", () => state(first)?.done && asked() === 2);
  expect(state(first)).toEqual({ state: "listening", by: "Mine", done: 1 / 3 });
  await first.close();
  hold.resolve();
  // What was heard is written down, and its sound is gone.
  expect(readdirSync(join(at, "sound"))).toEqual(["part-001.mp3", "part-002.mp3"]);
  expect(JSON.parse(readFileSync(join(at, "job.json"), "utf8"))).toMatchObject({ state: "working" });
  const next = make();
  next.resume();
  await until("the text", () => kept.length);
  // The one that was cut off is asked again, and no other.
  expect([asked(), fetched()]).toEqual([4, 0]);
  expect(kept[0]!.said.match(/Part \d/g)).toEqual(["Part 1", "Part 3", "Part 4"]);
  expect(kept[0]!.said).toContain("\n### 0:01\n");
  expect(services.about("mine").outside).toBe(false);
}, 20_000);

test("stopping keeps what was done for a day, and going on does the rest", async () => {
  const hold = Promise.withResolvers<void>();
  const { make, kept, state, until, asked, dir, file } = await open({ heard: async (at) => { if (at === 1) await hold.promise; return undefined as never; } });
  process.env.PATH = `${join(base, "bin")}:${process.env.PATH}`;
  mkdirSync(join(base, "bin"));
  writeFileSync(join(base, "bin/ffmpeg"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const at = threeParts(dir);
  const jobs = make();
  jobs.resume();
  await until("the first part", () => asked() === 2);
  await jobs.stop("p", "i");
  hold.resolve();
  expect(state(jobs)).toEqual({ state: "stopped", by: "Mine", done: 1 / 3 });
  jobs.start("p", "i", "Talk", file(), "mine");
  await until("the text", () => kept.length);
  expect(asked()).toBe(4);
  // Dropped: nothing is left.
  threeParts(dir, { state: "stopped" });
  const other = make();
  await other.drop("p", "i");
  expect([existsSync(at), state(other)]).toEqual([false, undefined]);
  // After a day it is gone by itself.
  threeParts(dir, { state: "failed", changed: Date.now() - 25 * 3600_000 });
  expect([state(make()), existsSync(at)]).toEqual([undefined, false]);
}, 20_000);

test("a busy service is asked again, a wrong answer is not, and what was heard stays", async () => {
  WAITS.waits = [10, 10];
  const answers = [() => new Response("", { status: 503 }), () => new Response("", { status: 429, headers: { "retry-after": "0.01" } }), () => Response.json({ text: "One." }), () => Response.json({ error: "No" }, { status: 400 })];
  const { make, state, until, asked, dir } = await open({ heard: (at) => answers[at]?.() ?? Response.json({ text: "More." }) });
  threeParts(dir);
  const jobs = make();
  jobs.resume();
  await until("the failure", () => state(jobs)?.state === "failed");
  expect(asked()).toBe(4);
  expect(state(jobs)).toMatchObject({ done: 1 / 3, problem: "Mine did not take the sound for the model m (400). No" });
}, 20_000);

test("nothing more is sent for a box that was removed, or when the user takes the yes back", async () => {
  let there = true;
  const one = await open({ has: () => there, heard: () => { there = false; return Response.json({ text: "x" }); } });
  threeParts(one.dir);
  const jobs = one.make();
  jobs.resume();
  await one.until("the end", () => one.state(jobs)?.state === "failed");
  expect([one.asked(), one.state(jobs)!.problem]).toEqual([1, "The box was removed."]);
  await jobs.drop("p", "i");
  there = true;
  threeParts(one.dir);
  await one.services.forget("mine");
  const next = one.make();
  next.resume();
  await one.until("the end", () => one.state(next)?.state === "failed");
  expect(one.state(next)!.problem).toContain("not allowed");
  expect(one.asked()).toBe(1);
}, 20_000);

cutting("outside: an own recording asks once, and a sound that is too long for the month is not sent", async () => {
  const seen: string[] = [];
  globalThis.fetch = (async (to: string, options: RequestInit) => { if (!String(to).startsWith("https://hear.example/")) return real(to, options); seen.push(String(to)); return Response.json({ text: "x" }); }) as typeof fetch;
  const { jobs, kept, until, file, services, state } = await open();
  const { ask } = jobs.start("p", "i", "My talk", file(), "far");
  expect(ask).toContain("“My talk” is your own recording. It would be sent to Far");
  expect(state()).toBeUndefined();
  jobs.start("p", "i", "My talk", file(), "far", true);
  await until("the text", () => kept.length);
  expect(seen).toHaveLength(1);
  expect(jobs.start("p", "i", "My talk", file("other"), "far")).toEqual({});
  await until("the second", () => kept.length === 2);
  services.limit("far", 0.08);
  jobs.start("p", "i", "My talk", file("third"), "far");
  await until("the limit", () => state()?.state === "failed");
  expect(state()!.problem).toContain("are left of the 0.08 hours for Far this month");
  expect(seen).toHaveLength(2);
}, 30_000);

test("without ffmpeg it says so, and nothing is fetched", async () => {
  const { jobs, file, fetched } = await open();
  process.env.PATH = join(base, "nothing");
  expect(() => jobs.start("p", "i", "Talk", file(), "mine")).toThrow("ffmpeg is not installed");
  expect(fetched()).toBe(0);
});

test("the text of a recording and of a link in their boxes, and reading the page again keeps what is said", async () => {
  const { project, map } = await openProject(base);
  const item = (id: string) => map().items.find((one: Item) => one.id === id)!;
  const textIn = async (id: string) => new TextDecoder().decode(await project.file((item(id).small ?? item(id).file)!.hash));
  await project.addItem({ id: "rec", kind: "file", name: "Talk.wav", file: { hash: project.addFile(wav([1])).hash, mime: "audio/wav" } });
  expect(item("rec").gives).toBe("name");
  const { from } = project.soundOf("rec");
  const said = written([heard(0, [{ at: 0, text: "Hello there." }])], "d");
  await project.keepSaid("rec", from, said);
  expect(item("rec")).toMatchObject({ gives: "all", version: 2 });
  expect(await textIn("rec")).toBe(`# Talk.wav\n\n${said}`);
  expect(wordsRef(item("rec"))).toEqual(item("rec").small);
  // What a plugin would save is text, and would take the place of the sound.
  const sound = item("rec").file!.hash;
  await expect(project.rewrite("rec", "text", sound)).rejects.toThrow("Only text files");
  expect(item("rec").file!.hash).toBe(sound);
  await expect(project.keepSaid("rec", { kind: "file", hash: "x" }, said)).rejects.toThrow("changed in the meantime");

  const { Project } = await import("../src/runs.ts");
  const before = Project.reader;
  ends.push(() => { Project.reader = before; });
  let facts = "# Frogs\n\nFacts\n";
  const offer = { plugin: "x", want: "sound", values: { address: "https://a.example/1" } };
  (project as unknown as { reader: typeof before }).reader = async () => ({ title: "Frogs", text: facts, sound: offer });
  await project.addItem({ id: "pod", kind: "link", text: "https://show.example/1" });
  for (let at = 0; at < 200 && !item("pod").file; at++) await Bun.sleep(10);
  expect(item("pod").sound).toEqual(offer);
  await project.keepSaid("pod", project.soundOf("pod").from, said);
  expect(item("pod").sound).toEqual({ ...offer, said: true });
  expect(await textIn("pod")).toBe(`# Frogs\n\nFacts\n\n${said}`);
  facts = "# Frogs\n\nNewer facts\n";
  const { version } = item("pod");
  project.readItem("pod");
  for (let at = 0; at < 200 && item("pod").version === version; at++) await Bun.sleep(10);
  expect(await textIn("pod")).toBe(`# Frogs\n\nNewer facts\n\n${said}`);
  expect(() => project.soundOf("nothing")).toThrow(UserError);
  await project.close();
});
