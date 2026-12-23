import { spawn } from "node:child_process";
import { accessSync, closeSync, constants, fstatSync, lstatSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import { UserError } from "./errors.ts";
import { textOf } from "./items.ts";
import type { ProgramAnswer } from "./plugin-api.ts";

/** What a program may use. `size`: of what it prints and writes. */
export const PROGRAM = { seconds: 90, size: 20_000_000, files: 20 };

/** Where a program is on this computer. Not one that a project brings along: `bun run` and the like put those first. */
export function findProgram(name: string, path = process.env.PATH ?? ""): string | undefined {
  for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir) || /(^|\/)node_modules(\/|$)/.test(dir)) continue;
    const at = join(dir, name);
    try {
      accessSync(at, constants.X_OK);
      if (statSync(at).isFile()) return at;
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

/** Runs a program without a shell, in an empty folder that is removed afterwards. Gives what it printed and the text files it left there. */
export async function runProgram(program: string, words: string[]): Promise<ProgramAnswer> {
  const name = program.split("/").at(-1)!;
  const dir = mkdtempSync(join(tmpdir(), "wanderful-program-"));
  try {
    const env = Object.fromEntries(["PATH", "HOME", "LANG", "TMPDIR"].flatMap((one) => (process.env[one] ? [[one, process.env[one]!]] : [])));
    // A group of its own, so that what it starts is ended with it.
    const child = spawn(program, words, { cwd: dir, env, shell: false, detached: true, stdio: ["ignore", "pipe", "ignore"] });
    const printed = await listen(child, name, () => sizeOf(dir));
    const files = filesIn(dir, name);
    if (!printed.trim() && !files.length) throw new UserError(`${name} found nothing, or did not work.`);
    return { printed, files };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function listen(child: ReturnType<typeof spawn>, name: string, written: () => number): Promise<string> {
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
      // Also when it ended well: something it started may go on.
      kill();
      problem === undefined ? done(Buffer.concat(parts).toString("utf8")) : fail(new UserError(problem));
    };
    const late = setTimeout(() => end(`${name} took too long.`), PROGRAM.seconds * 1000);
    const watch = setInterval(() => { if (written() > PROGRAM.size) end(`${name} wrote too much.`); }, 200);
    process.on("exit", kill);
    child.on("error", () => end(`${name} could not be started.`));
    child.stdout!.on("data", (part: Buffer) => {
      size += part.length;
      if (size > PROGRAM.size) end(`${name} said too much.`);
      else parts.push(part);
    });
    child.on("close", () => end());
  });
}

const sizeOf = (dir: string) => {
  let size = 0;
  for (const one of readdirSync(dir, { recursive: true }) as string[]) {
    try {
      size += lstatSync(join(dir, one)).size;
    } catch {}
  }
  return size;
};

/** Ordinary text files, not by way of a link to somewhere else. */
function filesIn(dir: string, name: string): ProgramAnswer["files"] {
  if (sizeOf(dir) > PROGRAM.size) throw new UserError(`${name} wrote too much.`);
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
