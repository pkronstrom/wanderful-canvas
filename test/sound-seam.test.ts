import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readManifest } from "../src/manifest.ts";
import { Plugins } from "../src/plugins.ts";
import { runForSound, SOUND } from "../src/programs.ts";
import { folders } from "./helpers.ts";

const mac = test.if(process.platform === "darwin");
const [path, limits] = [process.env.PATH, { ...SOUND }];
let base: string, bin: string, to: string, plugins: Plugins;
beforeEach(() => {
  ({ base } = folders());
  [bin, to] = [join(base, "bin"), join(base, "to")];
  for (const one of [bin, to]) mkdirSync(one);
  process.env.PATH = `${bin}:${path}`;
  plugins = new Plugins();
});
afterEach(() => {
  process.env.PATH = path;
  Object.assign(SOUND, limits);
  rmSync(base, { recursive: true, force: true });
});
const never = new AbortController().signal;
const make = (name: string, script: string) => { writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 }); return join(bin, name); };
const about = { why: "Get the sound", learns: "which one it is" };
const wants = { any: { gives: "sound", web: "any", ...about }, tool: { gives: "sound", program: "getsound", words: ["--", "{address}", "{id}"], ...about }, page: { web: "https://api.example/{id}", ...about } };
const manifest = (more: object = {}) => JSON.stringify({ api: 2, id: "reader", name: "Reader", version: "1", description: "Reads", attaches: [{ to: "link.read", run: "dist/read.js", for: ["show.example"] }], wants, ...more });
const add = (code: string) => {
  const from = join(base, "reader");
  mkdirSync(join(from, "dist"), { recursive: true });
  writeFileSync(join(from, "plugin.json"), manifest());
  writeFileSync(join(from, "dist/read.js"), code);
  plugins.add(from);
  plugins.choose("reader", { enabled: true });
  plugins.choose("reader", { want: { name: "page", on: true } });
};
const at = "https://show.example/1";
const from = (want: string, values: Record<string, string> = {}, address = at) => ({ kind: "link" as const, address, plugin: "reader", want, values });
const offering = (sound: unknown) => `export default async () => ({ title: "T", text: "x", sound: ${JSON.stringify(sound)} });`;

test("a manifest: any address is only for sound, and sound is only for links", () => {
  expect(readManifest(manifest()).wants.any).toEqual({ web: "any", gives: "sound", ...about });
  const bad = (want: object) => () => readManifest(manifest({ wants: { x: { ...about, ...want } } }));
  expect(bad({ web: "any" })).toThrow("Only sound can come from any address");
  expect(bad({ web: "https://a.example/x", gives: "sound" })).toThrow("Only sound can come from any address");
  expect(bad({ web: true, gives: "sound" })).toThrow("Only sound can come from any address");
  expect(bad({ web: "any", gives: "text" })).toThrow("newer Wanderful");
  expect(bad({ program: "sh", words: [], gives: "sound" })).toThrow("cannot be allowed");
  expect(() => readManifest(manifest({ attaches: [{ to: "file.view", run: "a.js", for: [".x"] }], wants: { any: wants.any } }))).toThrow("for sound");
});

mac("an offer is kept only when it names a want for sound and holds short words", async () => {
  add(offering({ want: "any", values: { address: "http://files.example/1.mp3" } }));
  const read = () => plugins.reader(at)!.read();
  expect((await read())!.sound).toEqual({ plugin: "reader", want: "any", values: { address: "http://files.example/1.mp3" }, host: "files.example" });
  for (const sound of [{ want: "page" }, { want: "constructor" }, { want: "none" }, { want: 3 }, "any", null, { want: "any" }, { want: "any", values: { address: "file:///etc/passwd" } }, { want: "any", values: { address: 3 } }, { want: "tool", values: "x" }, { want: "tool", values: { id: "x".repeat(2001) } }, { want: "tool", values: Object.fromEntries(Array.from({ length: 11 }, (_, one) => [`a${one}`, "x"])) }]) {
    add(offering(sound));
    expect([sound, (await read())!.sound]).toEqual([sound, undefined]);
  }
}, 30_000);

mac("a script cannot ask for sound itself, also when it is allowed", async () => {
  make("getsound", "echo ran > sound.mp3; echo ran");
  add(`export default async ({ ask }) => { const said = []; for (const one of ["any", "tool"]) await ask(one, { address: "https://a.example/1", id: "x" }).then(() => said.push("got"), (error) => said.push(error.message)); return { title: "T", text: said.join("|") }; };`);
  for (const name of ["any", "tool"]) plugins.choose("reader", { want: { name, on: true } });
  expect((await plugins.reader(at)!.read())!.text).toBe("Sound is only offered, and never asked for.|Sound is only offered, and never asked for.");
  await expect(plugins.ask("reader", "any", { address: "https://a.example/1" })).rejects.toThrow("may not do that");
});

test("the sound is got only by what the user allowed, and only for a link of the plugin", async () => {
  add(offering(undefined));
  const get = (one: ReturnType<typeof from>) => plugins.getSound(one, to, never, () => {});
  await expect(get(from("any"))).rejects.toThrow("Reader may not get the sound yet. Allow “Get the sound” in Settings, Plugins.");
  await expect(get(from("tool"))).rejects.toThrow("getsound is not installed");
  make("getsound", `printf '%s ' "$@" > sound.mp3`);
  await expect(get(from("tool", { id: "a1" }))).rejects.toThrow("may not get the sound yet");
  for (const name of ["any", "tool"]) plugins.choose("reader", { want: { name, on: true } });
  expect(await get(from("tool", { id: "a1", address: "https://evil.example/" }))).toBe("sound");
  expect(readFileSync(join(to, "sound"), "utf8")).toBe(`-- ${at} a1 `);
  await expect(get(from("tool", { id: "--exec" }))).rejects.toThrow("does not work");
  for (const other of ["https://other.example/1", "https://show.example:8443/1", "https://me:x@show.example/1", "no address"]) await expect(get(from("tool", { id: "a1" }, other))).rejects.toThrow("cannot get this sound");
  for (const want of ["page", "none", "constructor"]) await expect(get(from(want))).rejects.toThrow("cannot get this sound");
  // Where it is said to be is no place on the public web.
  for (const address of ["https://127.0.0.1/1.mp3", "https://192.168.1.1/1.mp3", "https://[::1]/1.mp3", "http://169.254.169.254/"]) await expect(get(from("any", { address }))).rejects.toThrow("not on the public web");
  plugins.choose("reader", { enabled: false });
  await expect(get(from("any", { address: "https://a.example/1" }))).rejects.toThrow("not on");
});

test("a program for sound leaves exactly one ordinary file, within its limits", async () => {
  writeFileSync(join(base, "secret.txt"), "secret");
  const run = (script: string) => runForSound(make("getsound", script), [], to, never);
  for (const script of ["true", "echo hello", "touch sound.mp3", "echo a > a; echo b > b", "mkdir a", `ln -s ${join(base, "secret.txt")} sound.mp3`, `ln ${join(base, "secret.txt")} sound.mp3`]) await expect(run(script)).rejects.toThrow("did not get the sound");
  expect(readdirSync(to)).toEqual([]);
  Object.assign(SOUND, { size: 100_000 });
  await expect(run("while :; do head -c 50000 /dev/zero >> sound.mp3; sleep 0.05; done")).rejects.toThrow("wrote too much");
  Object.assign(SOUND, { ...limits, seconds: 0.3 });
  await expect(run("sleep 20")).rejects.toThrow("took too long");
  Object.assign(SOUND, limits);
  const over = new AbortController();
  setTimeout(() => over.abort(), 200);
  await expect(runForSound(make("getsound", "sleep 20"), [], to, over.signal)).rejects.toThrow("was stopped");
}, 20_000);
