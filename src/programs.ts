import { spawn } from "node:child_process";
import { accessSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, delimiter, isAbsolute, join } from "node:path";
import { UserError } from "./errors.ts";
import { textOf } from "./items.ts";
import { runsAnything } from "./manifest.ts";
import type { ProgramAnswer } from "./plugin-api.ts";
import { appDir, privateDir } from "./store/paths.ts";

/** What a program may use. `size`: of what it prints and writes. `scratch`: with what it puts among its temporary files, where some unpack themselves. */
export const PROGRAM = { seconds: 90, size: 20_000_000, files: 20, scratch: 500_000_000 };
/** The same for one that gets sound, which can be a whole film. */
export const SOUND = { seconds: 45 * 60, size: 1_000_000_000, scratch: 2_000_000_000 };

/** Where programs are looked for. Not in what a project brings along: `bun run` and the like put that first. */
const placesIn = (path: string) => path.split(delimiter).filter((dir) => isAbsolute(dir) && !/(^|\/)node_modules(\/|$)/.test(dir));
/** What a program gets to know of our environment. Not all of it, because there can be keys in it. */
export const environment = (): Record<string, string> => ({ ...Object.fromEntries(["HOME", "LANG"].flatMap((one) => (process.env[one] ? [[one, process.env[one]!]] : []))), PATH: placesIn(process.env.PATH ?? "").join(delimiter) });
/** Where a program is on this computer, unless its name only leads to one that runs whatever it is given. */
export function findProgram(name: string, path = process.env.PATH ?? ""): string | undefined {
  for (const dir of placesIn(path)) {
    const at = join(dir, name);
    try {
      accessSync(at, constants.X_OK);
      if (statSync(at).isFile()) return runsAnything(basename(realpathSync(at))) ? undefined : at;
    } catch {}
  }
  return undefined;
}

/** Fills the gaps in the words for a program. `address`: the link that is read, which the plugin cannot choose. */
export function fillWords(words: string[], values: Record<string, unknown>, address: string): string[] {
  // It begins with https:// or http://, so it is never taken for an option.
  const link = new URL(address);
  if (!/^https?:$/.test(link.protocol)) throw new UserError("This is no link to a page.");
  return words.map((word) => word.replace(/\{(\w+)\}/g, (_, gap: string) => {
    if (gap === "address") return link.href;
    const value = Object.hasOwn(values, gap) ? values[gap] : undefined;
    // No slash, colon or space: neither a path, an address nor a second word. No dash first: no option.
    if (typeof value !== "string" || !/^[A-Za-z0-9_][\w.-]{0,199}$/.test(value)) throw new UserError(`“${gap}” is missing or does not work.`);
    return value;
  }));
}

/** Runs a program, and gives what it printed and the text files it left. */
export const runProgram = (program: string, words: string[], over?: AbortSignal): Promise<ProgramAnswer> => run(program, words, PROGRAM, over, (dir, printed) => {
  const name = basename(program);
  const files = filesIn(dir, name);
  if (!printed.trim() && !files.length) throw new UserError(`${name} found nothing, or did not work.`);
  return { printed, files };
});
/** Runs a program that writes one file with sound, and moves that into a folder of ours under our own name. */
export const runForSound = (program: string, words: string[], to: string, over: AbortSignal): Promise<string> => run(program, words, SOUND, over, (dir) => {
  const all = readdirSync(dir);
  const at = join(dir, all[0] ?? "");
  // Not by way of a link to somewhere else, or a second name of a file of the user.
  const file = all.length === 1 ? lstatSync(at) : undefined;
  if (!file?.isFile() || file.nlink > 1 || !file.size) throw new UserError(`${basename(program)} did not get the sound. It may be larger than 1 GB, not be there any more, or need a newer ${basename(program)}.`);
  renameSync(at, join(to, "sound"));
  return "sound";
});

/** Without a shell, in an empty folder that is removed afterwards. `take`: what is wanted of that folder. */
async function run<T>(program: string, words: string[], limits: Pick<typeof PROGRAM, "seconds" | "size" | "scratch">, over: AbortSignal | undefined, take: (dir: string, printed: string) => T): Promise<T> {
  const name = basename(program);
  // In Wanderful's own folder, where the commands of agents cannot reach. Among temporary files, one could put a link in the way of what the program writes.
  const all = privateDir(join(appDir(), "running"));
  // From when the app was stopped in the middle.
  for (const one of readdirSync(all)) if (Date.now() - lstatSync(join(all, one)).mtimeMs > 3600_000) away(join(all, one));
  const around = mkdtempSync(join(all, "p-"));
  const [dir, scratch] = [join(around, "work"), join(around, "scratch")];
  try {
    for (const one of [dir, scratch]) mkdirSync(one);
    const env = { ...environment(), TMPDIR: scratch };
    // A group of its own, so that what it starts is ended with it.
    const child = spawn(program, words, { cwd: dir, env, shell: false, detached: true, stdio: ["ignore", "pipe", "ignore"] });
    const printed = await listen(child, name, () => sizeOf(dir) > limits.size || sizeOf(scratch) > limits.scratch, limits.seconds, over);
    return take(dir, printed);
  } finally {
    away(around);
  }
}

function listen(child: ReturnType<typeof spawn>, name: string, tooMuch: () => boolean, seconds: number, over?: AbortSignal): Promise<string> {
  return new Promise((done, fail) => {
    const parts: Buffer[] = [];
    let size = 0;
    const kill = () => {
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch {}
    };
    const end = (problem?: string) => {
      clearTimeout(late);
      clearInterval(watch);
      process.off("exit", kill);
      over?.removeEventListener("abort", stop);
      // Also when it ended well: something it started may go on.
      kill();
      problem === undefined ? done(Buffer.concat(parts).toString("utf8")) : fail(new UserError(problem));
    };
    const late = setTimeout(() => end(`${name} took too long.`), seconds * 1000);
    const watch = setInterval(() => { if (tooMuch()) end(`${name} wrote too much.`); }, 200);
    process.on("exit", kill);
    const stop = () => end(`${name} was stopped.`);
    over?.addEventListener("abort", stop);
    if (over?.aborted) return stop();
    child.on("error", () => end(`${name} could not be started.`));
    child.stdout!.on("data", (part: Buffer) => {
      size += part.length;
      if (size > PROGRAM.size) end(`${name} said too much.`);
      else parts.push(part);
    });
    child.on("close", () => end());
  });
}

/** What cannot be deleted stays, and stands in nobody's way. */
function away(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {}
}

/** The program can do anything to its folders at any moment, and an error here would end Wanderful. One that hides something has too much. */
const sizeOf = (dir: string) => {
  let size = 0;
  let all: string[];
  try {
    all = readdirSync(dir, { recursive: true }) as string[];
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? 0 : Infinity;
  }
  for (const one of all) {
    try {
      size += lstatSync(join(dir, one)).size;
    } catch {}
  }
  return size;
};

/** Ordinary text files, not by way of a link to somewhere else. */
function filesIn(dir: string, name: string): ProgramAnswer["files"] {
  if (sizeOf(dir) > PROGRAM.size) throw new UserError(`${name} wrote too much.`);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort().slice(0, PROGRAM.files).flatMap((one) => {
    let file: number;
    try {
      file = openSync(join(dir, one), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    } catch {
      return [];
    }
    try {
      const text = fstatSync(file).isFile() ? textOf(readFileSync(file)) : undefined;
      return text === undefined ? [] : [{ name: one, text }];
    } finally {
      closeSync(file);
    }
  });
}
