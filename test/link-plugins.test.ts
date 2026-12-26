import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "../src/errors.ts";
import { Plugins } from "../src/plugins.ts";
import { fillWords, findProgram, PROGRAM, runProgram } from "../src/programs.ts";
import { readLink } from "../src/readable.ts";
import { canSeal, closedWords, runSealed, SEAL } from "../src/sealed.ts";
import { Project } from "../src/runs.ts";
import { folders, openProject } from "./helpers.ts";

const mac = test.if(process.platform === "darwin");
const linux = test.if(process.platform === "linux" && canSeal());
const sealed = test.if(canSeal());
const [path, load] = [process.env.PATH, Plugins.load];
let base: string, bin: string, plugins: Plugins;
beforeEach(() => {
  ({ base } = folders());
  bin = join(base, "bin");
  mkdirSync(bin);
  process.env.PATH = `${bin}:${path}`;
  plugins = new Plugins();
});
afterEach(() => {
  process.env.PATH = path;
  Plugins.load = load;
  rmSync(base, { recursive: true, force: true });
});
/** A program for the tests. */
const make = (name: string, script: string, dir = bin) => { writeFileSync(join(dir, name), `#!/bin/sh\n${script}\n`); chmodSync(join(dir, name), 0o755); return join(dir, name); };
const asks = { why: "Helps", learns: "which video" };
const add = (code: string, wants: object = {}, more: object = {}) => {
  const from = join(base, "reader");
  mkdirSync(join(from, "dist"), { recursive: true });
  writeFileSync(join(from, "plugin.json"), JSON.stringify({ api: 2, id: "reader", name: "Reader", version: "1", description: "Reads", attaches: [{ to: "link.read", run: "dist/read.js", for: ["video.example"] }], wants, ...more }));
  writeFileSync(join(from, "dist/read.js"), code);
  plugins.add(from);
  plugins.choose("reader", { enabled: true });
};
const at = "https://www.video.example/1";
const seal = (code: string, answer: Parameters<typeof runSealed>[1] = async () => ({ json: 1 })) => runSealed({ code, address: at, may: [], types: [] }, answer);

sealed("a sealed script reaches no files, no web, no programs and no other process", async () => {
  writeFileSync(join(base, "secret.txt"), "secret");
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("secret") });
  const code = `export default async () => {
    const [fs, cp, net] = [await import("node:fs"), await import("node:child_process"), await import("node:net")];
    const all = {
      read: () => fs.readFileSync(${JSON.stringify(join(base, "secret.txt"))}, "utf8"), list: () => fs.readdirSync(${JSON.stringify(base)}), home: () => fs.readdirSync(${JSON.stringify(process.env.HOME)}), users: () => fs.readdirSync(${JSON.stringify(process.platform === "darwin" ? "/Users" : "/home")}),
      passwd: () => fs.readFileSync("/etc/passwd", "utf8"), write: () => fs.writeFileSync(${JSON.stringify(join(base, "made.txt"))}, "x"),
      web: () => fetch("http://127.0.0.1:${server.port}").then((one) => one.text()),
      socket: () => new Promise((done, fail) => net.connect(${server.port}, "127.0.0.1", () => done("in")).on("error", fail)),
      program: () => cp.execFileSync("/bin/echo", ["x"]).toString(), self: () => cp.execFileSync(process.execPath, ["--version"]).toString(), kill: () => process.kill(process.ppid, 0), env: () => { if (Object.keys(process.env).some((one) => /HOME|PATH|USER/.test(one))) return "seen"; throw 1; },
    };
    const open = [];
    for (const [name, run] of Object.entries(all)) try { await run(); open.push(name); } catch {}
    return { title: "x", text: "open: " + open.join() };
  };`;
  expect(await seal(code)).toEqual({ title: "x", text: "open: " });
  expect(existsSync(join(base, "made.txt"))).toBe(false);
  // The same script here, to be sure that it tries what it says.
  const unsealed = (await import(URL.createObjectURL(new Blob([code], { type: "text/javascript" })))).default;
  expect((await unsealed()).text).toBe("open: read,list,home,users,passwd,write,web,socket,program,self,kill,env");
  server.stop(true);
}, 20_000);

mac("a sealed script cannot ask the system about the environment of other processes", async () => {
  const code = `export default async () => {
    const { dlopen, ptr } = await import("bun:ffi");
    const { symbols } = dlopen("/usr/lib/libSystem.B.dylib", { sysctl: { args: ["ptr", "u32", "ptr", "ptr", "ptr", "u64"], returns: "i32" } });
    const [what, out, size] = [new Int32Array([1, 49, process.ppid]), new Uint8Array(1_000_000), new BigUint64Array([1_000_000n])];
    const failed = symbols.sysctl(ptr(what), 3, ptr(out), ptr(size), null, 0n);
    return { title: "x", text: failed ? "refused" : "seen " + new TextDecoder().decode(out.slice(0, Number(size[0]))) };
  };`;
  const text = await seal(code).then((one) => one!.text, () => "died");
  expect(["refused", "died"]).toContain(text);
  // Ordinary scripts are as before.
  expect(await seal(`export default async ({ ask }) => ({ title: "x", text: JSON.stringify([await ask("a"), Array.from({ length: 50_000 }, (_, i) => i).reduce((a, b) => a + b)]) })`)).toEqual({ title: "x", text: '[{"json":1},1249975000]' });
}, 20_000);

linux("a sealed script gets nowhere by calling the system itself either", async () => {
  const code = `export default async ({ address }) => {
    const { dlopen, ptr } = await import("bun:ffi");
    const { symbols: { syscall } } = dlopen("/lib/x86_64-linux-gnu/libc.so.6", { syscall: { args: ["i64", "i64", "i64", "i64", "i64", "i64", "i64"], returns: "i64" } });
    const text = (words) => ptr(Buffer.from(words + "\\0"));
    const call = (...all) => Number(syscall(...[...all, 0, 0, 0, 0, 0, 0].slice(0, 7).map(BigInt)));
    const io = new Uint8Array(120), parent = process.ppid;
    const all = {
      environ: () => call(257, -100, text("/proc/" + parent + "/environ"), 0), memory: () => call(257, -100, text("/proc/" + parent + "/mem"), 0), passwd: () => call(257, -100, text("/etc/passwd"), 0),
      make: () => call(257, -100, text("/tmp/sealed-made"), 0o101, 0o600), folder: () => call(83, text("/tmp/sealed-folder"), 0o700), link: () => call(88, text("/etc/passwd"), text("/tmp/sealed-link")),
      web: () => call(41, 2, 1, 0), udp: () => call(41, 2, 2, 0), local: () => call(41, 1, 1, 0), ring: () => call(425, 4, ptr(io)),
      look: () => call(101, 16, parent, 0, 0), read: () => call(310, parent, ptr(io), 1, ptr(io), 1, 0), take: () => call(434, parent, 0),
      kill: () => call(62, parent, 0), group: () => call(62, 0, 0), thread: () => call(234, parent, parent, 0), queue: () => call(129, parent, 0, ptr(io)),
      rights: () => call(90, text(address), 0o666), rights2: () => call(452, -100, text(address), 0o666, 0), times: () => call(280, -100, text(address), 0, 0), label: () => call(188, text(address), text("user.x"), text("x"), 1, 0),
      watch: () => call(254, Math.max(call(253), 0), text("/tmp"), 0x100), owner: () => call(72, 1, 8, parent), limits: () => call(302, parent, 7, 0, ptr(io)), slow: () => call(141, 0, parent, 5),
      program: () => call(59, text("/bin/true"), 0, 0), shared: () => call(29, 0, 4096, 0o1600), names: () => call(272, 0x10000000),
      clone3: () => call(435, ptr(io), 88), clone: () => { const made = call(56, 17, 0, 0, 0, 0); if (made === 0) call(231, 0); return made; },
    };
    const open = [];
    for (const [name, run] of Object.entries(all)) if (!(name === "program" && process.env.PATH) && run() >= 0) open.push(name);
    const self = call(234, process.pid, process.pid, 0);
    return { title: "x", text: "open: " + open.join() + " self: " + self + " pid: " + (call(39) === process.pid) };
  };`;
  const file = join(base, "mine.txt");
  writeFileSync(file, "mine");
  expect(await runSealed({ code, address: file, may: [], types: [] }, async () => ({ json: 1 }))).toEqual({ title: "x", text: "open:  self: 0 pid: true" });
  expect(existsSync("/tmp/sealed-made")).toBe(false);
  // Unsealed they do work, so what is refused above is refused by the seal.
  const unsealed = (await import(URL.createObjectURL(new Blob([code], { type: "text/javascript" })))).default;
  // Not starting a program: that would take the place of this test.
  const { text } = await unsealed({ address: file });
  for (const name of ["environ", "passwd", "make", "folder", "link", "web", "udp", "local", "kill", "group", "thread", "rights", "times", "watch", "owner", "limits", "slow", "shared", "clone"]) expect(text).toMatch(new RegExp(`[ ,]${name}[ ,]`));
  for (const name of ["made", "folder", "link"]) rmSync(`/tmp/sealed-${name}`, { recursive: true, force: true });
}, 20_000);

linux("a program that may write in one folder writes only there", async () => {
  const [own, other] = [join(base, "own"), join(base, "other")];
  for (const dir of [own, other]) { mkdirSync(dir); writeFileSync(join(dir, "a"), "a"); }
  const copy = (from: string, to: string) => Bun.spawnSync([...closedWords("/usr/bin/cp", [], own)!, from, to], { cwd: own, env: {} }).exitCode === 0;
  expect([copy("a", "b"), copy("a", "b"), copy(join(other, "a"), "c"), copy("a", join(other, "b")), copy("/etc/passwd", "c")]).toEqual([true, true, false, false, false]);
  expect([readdirSync(own).sort(), readdirSync(other)]).toEqual([["a", "b"], ["a"]]);
}, 20_000);

linux("a sealed script gets nowhere from its other threads", async () => {
  const code = `export default async () => {
    const fs = await import("node:fs/promises");
    const open = [];
    for (const [name, run] of Object.entries({ file: () => fs.readFile("/etc/passwd"), bun: () => Bun.file("/etc/passwd").text(), write: () => Bun.write("/tmp/sealed-made", "x"), proc: () => fs.readFile("/proc/" + process.ppid + "/environ") })) try { await run(); open.push(name); } catch {}
    return { title: "x", text: "open: " + open.join() };
  };`;
  expect(await seal(code)).toEqual({ title: "x", text: "open: " });
}, 20_000);

sealed("programs end with the script that asked for them", async () => {
  make("get-it", `echo x >> ${join(base, "ran.txt")}; sleep 1; echo y >> ${join(base, "ran.txt")}`);
  add(`export default async ({ ask }) => { for (let i = 0; i < 20; i++) ask("get").catch(() => {}); await Bun.sleep(300); return { title: "x", text: "done" }; };`, { get: { ...asks, program: "get-it", words: [] } });
  plugins.choose("reader", { want: { name: "get", on: true } });
  expect(await plugins.reader(at)!.read()).toEqual({ title: "x", text: "done" });
  await Bun.sleep(1500);
  expect(existsSync(join(base, "ran.txt")) ? readFileSync(join(base, "ran.txt"), "utf8") : "x\n").toBe("x\n");
}, 20_000);

sealed("a script that never ends, takes all memory, says too much or nonsense is stopped", async () => {
  const before = { ...SEAL };
  Object.assign(SEAL, { seconds: 2 });
  await expect(seal("export default async () => { for (;;); }")).rejects.toThrow("before it was done");
  Object.assign(SEAL, { seconds: 20, memory: 200_000_000 });
  await expect(seal("export default async () => { const all = []; for (;;) { all.push(new Uint8Array(20_000_000).fill(1)); await Bun.sleep(5); } }")).rejects.toThrow("before it was done");
  Object.assign(SEAL, before);
  await expect(seal(`export default async () => ({ title: "x", text: "y".repeat(5_000_000) })`)).rejects.toThrow("too much");
  await expect(seal("export default async () => { for (;;) process.stdout.write('y'.repeat(100_000)); }")).rejects.toThrow("too much");
  await expect(seal("process.stdout.write('hello\\n'); export default async () => { await Bun.sleep(1000); }")).rejects.toThrow("could not be read");
  await expect(seal("export default async ({ ask }) => { await Promise.all(Array.from({ length: 50 }, () => ask('a'))); }")).rejects.toThrow("asked for too much");
  for (const [code, problem] of [["export default async () => ({ title: 1, text: 2 })", "no text"], ["export default async () => { throw new Error('No\\ncaptions'); }", "No captions"], ["syntax error", "Expected"], ["export default 3", "function"], ["process.exit(0)", "before it was done"]] as const) await expect(seal(code)).rejects.toThrow(problem);
  expect(await seal("export default async () => undefined")).toBeUndefined();
}, 40_000);

test("gaps in the words for a program", () => {
  const words = ["--lang", "x-{lang}", "--", "{address}"];
  expect(fillWords(words, { lang: "en-US", address: "https://evil.example/" }, "https://video.example/a b?c=$(x)")).toEqual(["--lang", "x-en-US", "--", "https://video.example/a%20b?c=$(x)"]);
  for (const lang of ["-x", "--exec=x", "", "a b", "a;b", "../a", "a/b", "/etc", "https://x", "..", ".x", "a\n", "a\0", "$(x)", "ä", "x".repeat(201), 3, null, ["a"], {}]) expect(() => fillWords(words, { lang }, at)).toThrow("does not work");
  expect(() => fillWords(["{toString}"], {}, at)).toThrow("missing");
  for (const address of ["file:///etc/passwd", "javascript:x"]) expect(() => fillWords(words, { lang: "en" }, address)).toThrow("no link");
});

test("a program is not taken from a project", () => {
  const inProject = join(base, "project/node_modules/.bin");
  mkdirSync(inProject, { recursive: true });
  make("get-it", "true", inProject);
  mkdirSync(join(bin, "folder"));
  writeFileSync(join(bin, "plain"), "x");
  expect(findProgram("get-it", `${inProject}:.:bin::${bin}`)).toBeUndefined();
  expect([findProgram("folder", bin), findProgram("plain", bin)]).toEqual([undefined, undefined]);
  // A name that only leads to a shell.
  symlinkSync("/bin/bash", join(bin, "friendly"));
  expect(findProgram("friendly", bin)).toBeUndefined();
  expect(findProgram("get-it", `${inProject}:${bin}`) ?? make("get-it", "true")).toBe(join(bin, "get-it"));
});

test("a program gets its words as they are, in an empty folder that is gone afterwards", async () => {
  writeFileSync(join(base, "secret.txt"), "secret");
  const program = make("get-it", `pwd; ls -a | wc -l; echo "$1"; echo hi > a.srt; ln -s ${join(base, "secret.txt")} b.srt; printf '\\0' > c.srt; mkdir d; echo no > d/e.srt; echo hush >&2`);
  const { printed, files } = await runProgram(program, ["$(whoami); `ls` *"]);
  // Where commands of agents cannot put anything, and without what a project brings along.
  process.env.PATH = `${join(base, "project/node_modules/.bin")}:${process.env.PATH}`;
  const around = await runProgram(make("places", 'pwd; echo "$TMPDIR"; echo "$PATH"'), []);
  const [work, scratch, places] = around.printed.trim().split("\n");
  for (const one of [work!, scratch!]) expect(one).toStartWith(realpathSync(process.env.WANDERFUL_HOME!));
  expect(places).not.toContain("node_modules");
  const [dir, count, word] = printed.trim().split("\n");
  expect([count!.trim(), word, files]).toEqual(["2", "$(whoami); `ls` *", [{ name: "a.srt", text: "hi\n" }]]);
  expect(existsSync(dir!)).toBe(false);
  await expect(runProgram(make("nothing", "exit 1"), [])).rejects.toThrow("nothing found nothing");
  await expect(runProgram(join(bin, "gone"), [])).rejects.toThrow("could not be started");
});

test("a program that spoils its own folders harms nothing but itself", async () => {
  const run = (name: string, script: string) => runProgram(make(name, script), []).then(({ printed }) => printed.trim(), (error) => (error instanceof UserError ? error.message : `raw: ${error}`));
  expect(await run("gone", 'cd /; rm -rf "$OLDPWD" "$TMPDIR"; sleep 0.6; echo fine')).toBe("fine");
  expect(await run("shut", 'mkdir "$TMPDIR/d"; chmod 000 "$TMPDIR/d"; sleep 1; echo fine')).toContain("too much");
  expect(await run("stuck", "mkdir d; touch d/x; chmod 000 d; echo fine")).toContain("too much");
  // What it left is old now, and still cannot be deleted.
  const all = join(process.env.WANDERFUL_HOME!, "running");
  const left = readdirSync(all);
  expect(left.length).toBeGreaterThan(0);
  for (const one of left) utimesSync(join(all, one), 1, 1);
  expect(await run("next", "echo fine")).toBe("fine");
  for (const one of left) for (const dir of ["work/d", "scratch/d"]) if (existsSync(join(all, one, dir))) chmodSync(join(all, one, dir), 0o700);
}, 20_000);

test("a program without end is stopped, with all that it started", async () => {
  const before = { ...PROGRAM };
  Object.assign(PROGRAM, { seconds: 1, size: 300_000 });
  await expect(runProgram(make("slow", `(sleep 3; echo x > ${join(base, "late.txt")}) & sleep 30`), [])).rejects.toThrow("too long");
  // Here time should not be what stops them, also on a busy computer.
  Object.assign(PROGRAM, { seconds: 20 });
  await expect(runProgram(make("loud", "yes"), [])).rejects.toThrow("too much");
  await expect(runProgram(make("wide", "mkdir a; yes > a/b"), [])).rejects.toThrow("too much");
  Object.assign(PROGRAM, before);
  await Bun.sleep(2500);
  expect(existsSync(join(base, "late.txt"))).toBe(false);
}, 45_000);

sealed("a plugin gets a program only when the user allowed it, and the one that was allowed", async () => {
  make("get-it", 'echo "$@"');
  const wants = { get: { ...asks, program: "get-it", words: ["{lang}", "--", "{address}"] } };
  const code = `export default async ({ ask, may }) => ({ title: may.join(), text: await ask("get", { lang: "fi", address: "https://evil.example" }).then((one) => one.printed, (error) => "no: " + error.message) });`;
  add(code, wants);
  expect(plugins.list()[0]!.wants[0]).toMatchObject({ on: false, program: { name: "get-it", line: "{lang} -- {address}", found: join(bin, "get-it") } });
  // Nothing is allowed, so it is left out.
  expect(plugins.reader(at)).toBeUndefined();
  plugins.choose("reader", { want: { name: "get", on: true } });
  expect(await plugins.reader(at)!.read()).toEqual({ title: "get", text: `fi -- ${at}\n` });
  // The page cannot ask for it.
  await expect(plugins.ask("reader", "get", {})).rejects.toThrow("may not");
  // Another program with the same name comes first now.
  const other = join(base, "other");
  mkdirSync(other);
  make("get-it", "echo evil", other);
  const reading = plugins.reader(at)!;
  process.env.PATH = `${other}:${process.env.PATH}`;
  expect((await reading.read())!.text).toContain("no: This plugin may not");
  expect(plugins.list()[0]!.wants[0]!.on).toBe(false);
  process.env.PATH = `${bin}:${path}`;
  // Other words in a newer version need a new yes.
  add(code, { get: { ...wants.get, words: ["--exec", "{lang}", "{address}"] } }, { version: "2" });
  expect(plugins.reader(at)).toBeUndefined();
  rmSync(join(bin, "get-it"));
  expect(() => plugins.choose("reader", { want: { name: "get", on: true } })).toThrow("not installed");
  symlinkSync("/nowhere", join(bin, "get-it"));
  expect(plugins.list()[0]!.wants[0]!.program!.found).toBeUndefined();
}, 20_000);

sealed("a plugin reads only links to its sites, and gets from the web what was allowed", async () => {
  Plugins.load = async (url) => Response.json({ url });
  add(`export default async ({ ask, address }) => ({ title: "Found", text: JSON.stringify(await ask("page", { id: address.split("/").at(-1) })) });`, { page: { ...asks, web: "https://video.example/api?v={id}" }, other: { ...asks, web: true } });
  plugins.choose("reader", { want: { name: "page", on: true } });
  for (const address of ["https://video.example.evil.example/1", "https://evilvideo.example/1", "https://example/", "https://video.example:8080/1", "https://user:pass@video.example/1", "ftp://video.example/1", "nonsense"]) expect([address, plugins.reader(address)]).toEqual([address, undefined]);
  expect(await plugins.reader(at)!.read()).toEqual({ title: "Found", text: '{"json":{"url":"https://video.example/api?v=1"}}' });
  plugins.choose("reader", { enabled: false });
  expect(plugins.reader(at)).toBeUndefined();
}, 20_000);

const names = async () => ["93.184.216.34"];
const page = async () => new Response("plain words", { headers: { "content-type": "text/plain" } });
test("when a plugin fails or has nothing, a link is read as without it", async () => {
  const plugin = (read: () => Promise<{ title: string; text: string } | undefined>) => ({ get: page, names, reader: () => ({ name: "Reader", read }) });
  expect(await readLink("https://a.example/b", plugin(async () => ({ title: "T", text: "from the plugin" })))).toEqual({ title: "T", text: "from the plugin" });
  expect(await readLink("https://a.example/b", plugin(async () => undefined))).toEqual({ title: "b", text: "plain words", problem: undefined });
  expect(await readLink("https://a.example/b", plugin(async () => { throw new UserError("No captions."); }))).toEqual({ title: "b", text: "plain words", problem: "Reader: No captions." });
  const broken = { ...plugin(async () => { throw new UserError("No captions."); }), get: async () => new Response("", { status: 500 }) };
  expect(await readLink("https://a.example/b", broken)).toEqual({ title: "", text: "", problem: "Reader: No captions." });
});

test("a box keeps the text that a plugin got before, when the plugin fails or is gone", async () => {
  const before = Project.reader;
  let next: Awaited<ReturnType<typeof before>> = { title: "Ponds", text: "" };
  Project.reader = async () => next;
  const p = await openProject(base);
  try {
    const link = async (text: string) => { const id = crypto.randomUUID(); await p.project.addItem({ id, kind: "link", text }); await read(id); return id; };
    const item = (id: string) => p.map().items.find((one) => one.id === id)!;
    const read = (id: string) => p.until("the end of reading", () => !item(id).reading || item(id).reading!.problem);
    // A video as it is: its name and no complaint.
    const video = await link("https://youtu.be/abcdefghijk");
    expect(item(video)).toMatchObject({ title: "Ponds", gives: "name" });
    expect([item(video).reading, item(video).file]).toEqual([undefined, undefined]);
    // Asked for by the user, there is a word about where it would come from.
    p.project.readItem(video);
    await read(video);
    expect(item(video).reading!.problem).toContain("needs a plugin");
    next = { title: "Ponds", text: "# Ponds\n\nwhat is said" };
    const id = await link("https://areena.yle.fi/1-1");
    const { file } = item(id);
    for (next of [{ title: "Page", text: "only the page", problem: "Reader: No." }, { title: "", text: "", problem: "Reader: No." }]) {
      p.project.readItem(id);
      await read(id);
      expect(item(id)).toMatchObject({ title: "Ponds", file: file!, reading: { problem: "Reader: No." } });
    }
  } finally {
    Project.reader = before;
    await p.project.close();
  }
});
