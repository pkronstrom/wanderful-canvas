import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, createReadStream, existsSync, type Dirent, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { UserError } from "../errors.ts";
import { BESIDE } from "../pdf-notes.ts";
import { folderIn, inTheOpen, type Place } from "../shared.ts";
import { appDir, privateDir } from "../store/paths.ts";
import { isInside, realPath, sameFile as sameName } from "../tools/rules.ts";
import { freeName } from "./names.ts";

/** What a file was when it was last looked at. `ino` stays the same when it is renamed or moved, and a copy has another one. */
export type Stamp = { hash: string; size: number; mtime: number; ino?: number };
type Found = { path: string; size: number; ino: number };

const PART = /^\.[0-9a-f-]{36}\.part$/;
/** What editors call the old file while they save the new one. */
const BACKUP = /~$|\.(bak|orig|old|tmp)$/i;
const SKIP = new Set(["node_modules", "dist", "build", "target", "__pycache__"]);
const MAX_LOOKED_AT = 5000;
const MAX_OTHERS = 500;

/** The nearest folder from `dir` up that holds something with this name, or else `dir` itself. */
export function rootOf(dir: string, holds?: string): string {
  for (let at = dir; holds; at = dirname(at)) {
    if (existsSync(join(at, holds))) return at;
    if (at === dirname(at)) break;
  }
  return dir;
}
const info = (path: string) => {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOTDIR") return undefined;
    throw unreadable(path);
  }
};
const unreadable = (path: string) => new UserError(`“${basename(path)}” cannot be read.`);
export const hashOf = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Whether a folder is in a git repository. */
export function inGit(path: string): boolean {
  for (let at = path; ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) return true;
    if (dirname(at) === at) return false;
  }
}

/** Says in plain words why the disk said no. */
function trying<T>(what: string, work: () => T): T {
  try {
    return work();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOSPC" || code === "EDQUOT") throw new UserError(`${what} was not saved, because the disk is full.`);
    if (code === "EACCES" || code === "EPERM" || code === "EROFS") throw new UserError(`${what} was not saved, because Wanderful may not write in this folder.`);
    throw error;
  }
}

/** The folder with what is on a canvas. All paths are inside it, with `/`. Nothing else in Wanderful writes there. */
export class CanvasFolder {
  private constructor(readonly dir: string, private place: Place, private bin: string) {}

  /** Changes nothing yet: the folder is made when there is something to put in it. */
  static open(root: string, place: Place, bin: string): CanvasFolder {
    const real = realPath(root);
    const dir = join(real, folderIn(place));
    if (isInside(realPath(appDir()), dir)) throw new UserError("Wanderful keeps its own data here. Choose another folder.");
    const found = info(dir);
    // A repo that was cloned can hold a link here that leads anywhere.
    if (found && !found.isDirectory()) throw new UserError(`${dir} is not a folder of its own, so Wanderful will not write there. Remove it, or keep the canvas's files in the folder itself.`);
    const folder = new CanvasFolder(dir, place, bin);
    folder.clearParts();
    return folder;
  }

  /** The full path of a file here. Refuses what would lead somewhere else. */
  full(path: string): string {
    const steps = path.split("/");
    if (!path || steps.some((step) => !step || step === "." || step === "..")) throw new UserError("This is not a file on the canvas.");
    let at = this.dir;
    for (const step of steps) {
      at = join(at, step);
      if (info(at)?.isSymbolicLink()) throw new UserError(`${path} is a link, and Wanderful does not follow links on the canvas.`);
    }
    return at;
  }

  exists(path: string): boolean {
    return !!info(this.full(path))?.isFile();
  }

  /** Whole or not at all. `fresh`: never on top of a file that is there. */
  write(path: string, bytes: Uint8Array, fresh = false): Stamp {
    const to = this.full(path);
    return trying(`“${basename(path)}”`, () => {
      this.make(dirname(to));
      const before = info(to);
      if (fresh && before) throw new UserError(`There is already a file called ${path}.`);
      const part = join(dirname(to), `.${crypto.randomUUID()}.part`);
      try {
        writeFileSync(part, bytes, { flag: "wx" });
        if (before) chmodSync(part, before.mode & 0o777);
        renameSync(part, to);
      } catch (error) {
        rmSync(part, { force: true });
        throw error;
      }
      const made = info(to)!;
      return { hash: hashOf(bytes), size: bytes.length, mtime: made.mtimeMs, ino: made.ino };
    });
  }

  read(path: string): { bytes: Uint8Array; stamp: Stamp } | undefined {
    const from = this.full(path);
    const found = info(from);
    if (!found?.isFile()) return undefined;
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(readFileSync(from));
    } catch {
      throw unreadable(from);
    }
    return { bytes, stamp: { hash: hashOf(bytes), size: bytes.length, mtime: found.mtimeMs, ino: found.ino } };
  }

  /** Its stamp, without holding the whole file in memory. */
  async stamp(path: string): Promise<Stamp | undefined> {
    const from = this.full(path);
    const found = info(from);
    if (!found?.isFile()) return undefined;
    const hash = createHash("sha256");
    try {
      for await (const chunk of createReadStream(from)) hash.update(chunk as Uint8Array);
    } catch {
      throw unreadable(from);
    }
    return { hash: hash.digest("hex"), size: found.size, mtime: found.mtimeMs, ino: found.ino };
  }

  /** Size and time only, so it can be asked often. Nothing when the file is gone. */
  glance(path: string): { size: number; mtime: number; ino: number } | undefined {
    const found = info(this.full(path));
    return found?.isFile() ? { size: found.size, mtime: found.mtimeMs, ino: found.ino } : undefined;
  }

  /** Removes a file that is Wanderful's own, by its first line. */
  drop(path: string, mark: string): void {
    if (this.starts(path, mark)) rmSync(this.full(path));
  }
  /** Removes a file only while it holds exactly this. */
  dropSame(path: string, hash: string): boolean {
    if (this.read(path)?.stamp.hash !== hash) return false;
    trying(`“${basename(path)}”`, () => rmSync(this.full(path)));
    return true;
  }
  dropEmpty(path?: string): void {
    const dir = path === undefined ? this.dir : this.full(path);
    if (info(dir)?.isDirectory() && !readdirSync(dir).length) rmdirSync(dir);
  }
  starts = (path: string, mark: string) => {
    const found = info(join(this.dir, path))?.isFile() && this.read(path);
    return !!found && new TextDecoder().decode(found.bytes.subarray(0, 200)).startsWith(mark);
  };

  /** Whether anything at all has this name, also a folder or a link. */
  taken = (path: string) => !!info(join(this.dir, path));

  /** A path that is not taken. `own` is the box's file now, which does not count. */
  free(name: string, sub?: string, own?: string): string {
    const at = (name: string) => (sub ? `${sub}/${name}` : name);
    const mine = own && info(this.full(own))?.ino;
    return at(freeName(name, (name) => {
      const found = info(join(this.dir, at(name)));
      return !!found && found.ino !== mine;
    }));
  }

  rename(from: string, to: string): void {
    const [a, b] = [this.full(from), this.full(to)];
    const there = info(b);
    if (there && there.ino !== info(a)?.ino) throw new UserError(`There is already a file called ${to}.`);
    trying(`“${basename(to)}”`, () => {
      this.make(dirname(b));
      renameSync(a, b);
    });
  }

  /** A PDF was renamed or moved in another program: the notes on it follow. */
  bringNotes = (from: string, to: string) => along(join(this.dir, from), this.full(to));

  /** Takes a file away without deleting it. */
  toBin(id: string, path: string): void {
    const from = this.full(path);
    if (!info(from)?.isFile()) return;
    const to = join(privateDir(this.bin), id);
    rmSync(to, { recursive: true, force: true });
    mkdirSync(to, { mode: 0o700 });
    trying(`“${basename(path)}”`, () => move(from, join(to, basename(path))));
    along(from, join(to, basename(path)));
  }

  inBin(id: string, path: string): boolean {
    return this.binPath(id, path) !== undefined;
  }
  binPath(id: string, path: string): string | undefined {
    const at = join(this.bin, id, basename(path));
    return info(at)?.isFile() ? at : undefined;
  }

  /** Moves a file here from another canvas folder and says where it is now. */
  take(from: CanvasFolder, path: string): string {
    const sub = path.split("/").slice(0, -1).join("/");
    const to = this.free(basename(path), sub || undefined);
    trying(`“${basename(path)}”`, () => {
      this.make(dirname(this.full(to)));
      move(from.full(path), this.full(to));
    });
    along(from.full(path), this.full(to));
    return to;
  }

  /** What stays the same about a folder here when it is renamed or moved. Nothing when there is no such folder. */
  folderIno(path: string): number | undefined {
    const found = info(this.full(path));
    return found?.isDirectory() ? found.ino : undefined;
  }
  /** Where a folder went that was renamed or moved in another program. */
  findFolder(ino: number): string | undefined {
    const inside: string[] = [];
    for (const _ of this.walk(inside));
    return inside.find((path) => info(join(this.dir, path))?.ino === ino);
  }

  /** Removes what is left of an emptied canvas folder: our own folders, only when nothing is in them. `tabs`: those of tabs. */
  leave(tabs: readonly string[] = []): void {
    const only = (dir: string, ...names: string[]) => !!info(dir)?.isDirectory() && readdirSync(dir).every((name) => names.includes(name));
    const inside = (dir: string) => [join(dir, "files"), join(dir, "conversations")];
    for (const dir of [...tabs.flatMap((tab) => [...inside(join(this.dir, tab)), join(this.dir, tab)]), ...inside(this.dir)]) if (only(dir)) rmdirSync(dir);
    if (this.place === "expanded") return;
    if (inTheOpen(this.place)) this.dropEmpty();
    else if (only(this.dir, ".gitignore")) rmSync(this.dir, { recursive: true });
  }

  /** Puts it back and says where, or nothing when it is not in the bin. */
  fromBin(id: string, path: string): string | undefined {
    const from = join(this.bin, id, basename(path));
    if (!info(from)?.isFile()) return undefined;
    const sub = path.split("/").slice(0, -1).join("/");
    const back = this.free(basename(path), sub || undefined);
    trying(`“${basename(path)}”`, () => {
      this.make(dirname(this.full(back)));
      move(from, this.full(back));
    });
    along(from, this.full(back));
    rmSync(join(this.bin, id), { recursive: true, force: true });
    return back;
  }

  /** Every file here, for more than one search. */
  files = (): Found[] => [...this.walk()];

  /** Where a file went that was renamed or moved in another program. Another file with the same content is not it. */
  async find(stamp: Stamp, known: Iterable<string>, files: readonly Found[] = this.files()): Promise<string | undefined> {
    const found = stamp.ino !== undefined && files.find((one) => one.ino === stamp.ino && one.size === stamp.size && !BACKUP.test(one.path));
    if (!found || [...known].some((one) => sameName(one) === sameName(found.path))) return undefined;
    const now = await this.stamp(found.path).catch(() => undefined);
    return now?.hash === stamp.hash ? found.path : undefined;
  }

  /** Files here that no box shows. */
  others(known: Iterable<string>): string[] {
    const taken = new Set([...known].map(sameName));
    const found: string[] = [];
    for (const { path } of this.walk()) {
      if (found.length >= MAX_OTHERS) break;
      if (!taken.has(sameName(path))) found.push(path);
    }
    return found.sort((a, b) => a.localeCompare(b));
  }

  /** `folders` gets every folder that was looked into. */
  private *walk(folders?: string[]): Generator<Found> {
    const todo = [""];
    let looked = 0;
    for (let sub = todo.shift(); sub !== undefined; sub = todo.shift()) {
      let entries: Dirent[];
      try {
        entries = readdirSync(join(this.dir, sub), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.name.startsWith(".") || ++looked > MAX_LOOKED_AT) continue;
        const path = sub ? `${sub}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (SKIP.has(entry.name)) continue;
          todo.push(path);
          folders?.push(path);
        } else if (entry.isFile()) {
          let found: ReturnType<typeof info>;
          try {
            found = info(join(this.dir, path));
          } catch {}
          if (found) yield { path, size: found.size, ino: found.ino };
        }
      }
    }
  }

  private make(dir: string): void {
    mkdirSync(dir, { recursive: true });
    if (inTheOpen(this.place)) return;
    const ignore = join(this.dir, ".gitignore");
    const found = info(ignore);
    if (found && !found.isFile()) throw new UserError(`${ignore} is not a plain file, so Wanderful will not write in this folder.`);
    const lines = found ? readFileSync(ignore, "utf8") : "";
    // The last rule wins, and a repo that was cloned can bring rules that take this one back.
    if (lines.split(/\r?\n/).findLast((line) => line.trim() && !line.startsWith("#")) !== "*") writeFileSync(ignore, `${lines}${lines && !lines.endsWith("\n") ? "\n" : ""}*\n`);
  }

  /** What a crash left halfway. */
  clearParts(sub = ""): void {
    for (const dir of [join(this.dir, sub), join(this.dir, sub, "files"), join(this.dir, sub, "conversations")]) {
      try {
        for (const name of readdirSync(dir)) if (PART.test(name)) rmSync(join(dir, name), { force: true });
      } catch {} // not there, or not ours to clean
    }
  }
}

/** The notes on a PDF go where the PDF went. Never over others. */
function along(from: string, to: string): void {
  if (!/\.pdf$/i.test(from) || !info(`${from}${BESIDE}`)?.isFile() || info(`${to}${BESIDE}`)) return;
  trying(`“${basename(from)}${BESIDE}”`, () => move(`${from}${BESIDE}`, `${to}${BESIDE}`));
}

/** Also to another disk. */
function move(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    copyFileSync(from, to);
    rmSync(from);
  }
}
