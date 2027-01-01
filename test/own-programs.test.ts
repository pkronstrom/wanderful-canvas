import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { canInstall, steps } from "../src/own-programs.ts";
import { programsOf } from "../src/plugin-state.ts";
import { Plugins } from "../src/plugins.ts";
import { appDir } from "../src/store/paths.ts";
import { folders } from "./helpers.ts";

const here = test.if(canInstall());
const get = steps.get;
let base: string, plugins: Plugins, asked: string[];
/** Makes what uv would, without loading anything. */
const pretend = (version: string, program = "fetcher") => async (dir: string, from: string) => {
  asked.push(from);
  const [bin, site] = [join(dir, "tools/fetcher/bin"), join(dir, `tools/fetcher/lib/python3.13/site-packages/Fetch_er-${version}.dist-info`)];
  for (const one of [bin, site, join(dir, "bin")]) mkdirSync(one, { recursive: true });
  writeFileSync(join(bin, program), "#!/bin/sh\necho hello\n");
  chmodSync(join(bin, program), 0o755);
  symlinkSync(join(bin, program), join(dir, "bin", program));
};
const from = { package: "fetch-er[more]", megabytes: 5 };
const add = (id: string, more: object = { from }) => {
  const at = join(base, id);
  mkdirSync(join(at, "dist"), { recursive: true });
  writeFileSync(join(at, "plugin.json"), JSON.stringify({ api: 2, id, name: id, version: "1", description: "Reads", attaches: [{ to: "link.read", run: "dist/read.js", for: ["video.example"] }], wants: { it: { program: "fetcher", words: ["{address}"], why: "Helps", learns: "which video", ...more } } }));
  writeFileSync(join(at, "dist/read.js"), "export default async () => undefined;");
  plugins.add(at);
};
const program = (id = "one") => plugins.list().find((one) => one.id === id)!.wants[0]!.program!;
const times = () => readdirSync(join(appDir(), "programs/own/fetcher"));
beforeEach(() => { ({ base } = folders()); plugins = new Plugins(); asked = []; steps.get = pretend("1.0"); });
afterEach(() => { steps.get = get; rmSync(base, { recursive: true, force: true }); });

here("a program is installed once for two presses, updated, and removed", async () => {
  add("one");
  expect([program(), programsOf(plugins.list()[0]!).length]).toEqual([{ name: "fetcher", found: undefined, from }, 1]);
  await Promise.all([plugins.getProgram("one", "fetcher"), plugins.getProgram("one", "fetcher")]);
  expect([asked, program().own, plugins.list()[0]!.wants[0]!.on]).toEqual([["fetch-er[more]"], "1.0", true]);
  steps.get = pretend("2.0");
  await plugins.getProgram("one", "fetcher");
  expect([program().own, times().length]).toEqual(["2.0", 1]);
  plugins.dropProgram("one", "fetcher");
  expect([program().found, existsSync(join(appDir(), "programs"))]).toEqual([undefined, false]);
});

here("one that fails, or was cut off, leaves the one before as it was", async () => {
  add("one");
  await plugins.getProgram("one", "fetcher");
  steps.get = async (dir) => { mkdirSync(join(dir, "bin")); throw new Error("no web"); };
  await expect(plugins.getProgram("one", "fetcher")).rejects.toThrow("no web");
  steps.get = pretend("3.0", "other");
  await expect(plugins.getProgram("one", "fetcher")).rejects.toThrow("has no program fetcher");
  const cut = join(appDir(), "programs/own/fetcher", String(Date.now() + 1e6));
  mkdirSync(cut);
  await pretend("9.0")(cut, "");
  expect([program().own, times().length]).toEqual(["1.0", 2]);
});

here("it goes with the last plugin that needs it", async () => {
  add("one");
  add("two", {});
  await plugins.getProgram("one", "fetcher");
  // Another plugin can use it, and cannot say where it comes from.
  expect(program("two").own).toBe("1.0");
  await expect(plugins.getProgram("two", "fetcher")).rejects.toThrow("does not say");
  plugins.remove("one");
  expect(program("two").own).toBe("1.0");
  plugins.remove("two");
  expect(existsSync(join(appDir(), "programs"))).toBe(false);
});

test("a manifest names only a package, and nothing that steers the installer", () => {
  for (const name of ["--index-url=x", "git+https://x.example/a", "a b", "a==1", "a @ https://x.example", "../a", "a[", ""]) expect(() => add("one", { from: { package: name, megabytes: 5 } })).toThrow("cannot be used");
  for (const megabytes of [0, 1.5, "5", 1e9]) expect(() => add("one", { from: { package: "fine", megabytes } })).toThrow("cannot be used");
});
