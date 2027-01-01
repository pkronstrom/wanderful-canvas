import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "./errors.ts";
import type { FromPyPI } from "./plugin-api.ts";
import { environment, findProgram } from "./programs.ts";
import { appDir, privateDir } from "./store/paths.ts";

/**
 * Programs that the user had installed from the page of a plugin. Each is in a folder of Wanderful's own, where the commands of agents
 * cannot reach, and nothing else on this computer changes. They come from PyPI by way of uv, which is one file in a fixed version.
 */
const UV = "0.14.0";
/** What the archive of each build has to be. Nothing else is unpacked. */
const BUILDS: Record<string, [name: string, sha256: string]> = {
  "darwin arm64": ["aarch64-apple-darwin", "9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1"],
  "darwin x64": ["x86_64-apple-darwin", "07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45"],
  "linux arm64": ["aarch64-unknown-linux-gnu", "8c02faed8eca1fba99194a9ee56c4795ff78d894bb28559cc2898257d7a88fef"],
  "linux x64": ["x86_64-unknown-linux-gnu", "5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9"],
};
const LONGEST = 5 * 60_000;
const DONE = "installed.json";

const build = () => BUILDS[`${process.platform} ${process.arch}`];
export const canInstall = () => !!build();
const ours = () => join(appDir(), "programs");
const homeOf = (program: string) => join(ours(), "own", program);
/** Newest first. Each time has a folder of its own, so one that was cut off never stands in for a good one. */
const timesOf = (program: string) => (existsSync(homeOf(program)) ? readdirSync(homeOf(program)).filter((one) => /^\d+$/.test(one)).sort((a, b) => Number(b) - Number(a)) : []);

/** Where such a program is, and its version. */
export function ownProgram(program: string): { at: string; version: string } | undefined {
  for (const time of timesOf(program)) {
    const dir = join(homeOf(program), time);
    if (!existsSync(join(dir, DONE))) continue;
    const at = findProgram(program, join(dir, "bin"));
    if (at) return { at, version: String(JSON.parse(readFileSync(join(dir, DONE), "utf8")).version) };
  }
  return undefined;
}
export function removeOwn(program: string): void {
  rmSync(homeOf(program), { recursive: true, force: true });
  // With the last one, what was only there to get them goes too.
  const all = join(ours(), "own");
  if (existsSync(all) && !readdirSync(all).length) rmSync(ours(), { recursive: true, force: true });
}

/** Two presses, or two pages, wait for the same one. */
const going = new Map<string, Promise<void>>();
/** Also gets a newer one. The one before goes only when that is there. */
export function installOwn(program: string, from: FromPyPI): Promise<void> {
  const known = going.get(program);
  if (known) return known;
  const work = install(program, from).finally(() => going.delete(program));
  going.set(program, work);
  return work;
}
async function install(program: string, from: FromPyPI): Promise<void> {
  const before = timesOf(program);
  const time = String(Math.max(Date.now(), Number(before[0] ?? 0) + 1));
  const dir = join(homeOf(program), time);
  privateDir(ours());
  mkdirSync(dir, { recursive: true });
  try {
    await steps.get(dir, from.package);
    if (!findProgram(program, join(dir, "bin"))) throw new UserError(`The package ${from.package} has no program ${program} that can be used.`);
    writeFileSync(join(dir, DONE), JSON.stringify({ package: from.package, version: versionIn(dir, from.package) }));
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  for (const old of before) rmSync(join(homeOf(program), old), { recursive: true, force: true });
}
const plain = (name: string) => name.toLowerCase().replace(/\[.*/, "").replace(/[-_.]+/g, "_");
/** As the package itself says it. */
function versionIn(dir: string, from: string): string {
  const all = readdirSync(join(dir, "tools"), { recursive: true }) as string[];
  for (const path of all) {
    const [, name, version] = /\/site-packages\/([^/]+)-([^/-]+)\.dist-info$/.exec(path) ?? [];
    if (name && version && plain(name) === plain(from)) return version;
  }
  return "";
}

/** Put in the place of this in tests, which load nothing. */
export const steps = {
  async get(dir: string, from: string): Promise<void> {
    const uv = await getUv();
    const cache = join(dir, "cache");
    await run(uv, [
      // Only what is ready built, so nothing of it runs meanwhile. Nobody's own settings, and no other place to get it from.
      "tool", "install", "--quiet", "--no-config", "--no-build", "--default-index", "https://pypi.org/simple",
      // Python too is our own, so that it still works when the one on this computer is changed.
      "--managed-python", "--python", "3.13", "--", from,
    ], dir, { UV_TOOL_DIR: join(dir, "tools"), UV_TOOL_BIN_DIR: join(dir, "bin"), UV_CACHE_DIR: cache, UV_PYTHON_INSTALL_DIR: join(ours(), "python"), UV_PYTHON_INSTALL_BIN: "0" }, `${from} could not be installed`);
    rmSync(cache, { recursive: true, force: true });
  },
};

async function getUv(): Promise<string> {
  const [name, sha256] = build() ?? [];
  if (!name) throw new UserError("Programs cannot be installed from here on this kind of computer.");
  const dir = join(ours(), `uv-${UV}`);
  const uv = join(dir, `uv-${name}`, "uv");
  if (existsSync(uv)) return uv;
  const answer = await fetch(`https://github.com/astral-sh/uv/releases/download/${UV}/uv-${name}.tar.gz`, { signal: AbortSignal.timeout(LONGEST) }).catch(() => undefined);
  if (!answer?.ok) throw new UserError("The installer could not be loaded from github.com. Try again later.");
  const bytes = new Uint8Array(await answer.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new UserError("The installer that came is not the one that was expected, so nothing was installed.");
  const fresh = `${dir}.${process.pid}.${Date.now()}`;
  mkdirSync(fresh);
  try {
    writeFileSync(join(fresh, "uv.tar.gz"), bytes);
    await run("tar", ["-xzf", "uv.tar.gz"], fresh, {}, "The installer could not be unpacked");
    rmSync(join(fresh, "uv.tar.gz"));
    if (!existsSync(uv)) renameSync(fresh, dir);
  } finally {
    rmSync(fresh, { recursive: true, force: true });
  }
  return uv;
}

const run = (program: string, words: string[], cwd: string, more: Record<string, string>, problem: string): Promise<void> => new Promise((done, fail) => {
  const child = spawn(program, words, { cwd, env: { ...environment(), ...more }, shell: false, stdio: ["ignore", "ignore", "pipe"], timeout: LONGEST, killSignal: "SIGKILL" });
  const stop = () => void child.kill("SIGKILL");
  process.on("exit", stop);
  let said = "";
  child.stderr!.on("data", (part: Buffer) => { said = (said + part.toString("utf8")).slice(-2000); });
  child.on("error", () => fail(new UserError(`${problem}. ${program} could not be started.`)));
  child.on("close", (code) => {
    process.off("exit", stop);
    if (code === 0) return done();
    const why = said.replace(/\x1b\[[\d;]*m/g, "").split("\n").map((line) => line.replace(/^[\s×╰─▶│]+|^error: /g, "").trim()).find(Boolean);
    fail(new UserError(`${problem}. ${code === null ? "It took too long." : (why ?? "")}`.trim()));
  });
});
