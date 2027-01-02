import type { ProjectDb } from "../store/project-db.ts";
import { holdsSecrets, sameFile as sameName } from "../tools/rules.ts";
import { isBeside } from "../pdf-notes.ts";
import type { CanvasFolder } from "./folder.ts";
import { CONVERSATIONS } from "./kept-files.ts";

const PASSED = "passed-files";
/** What programs leave for a moment, or beside the file that somebody has open. */
const PASSING = /~$|(^|\/)~\$|\.(bak|orig|old|tmp|temp|part|partial|download|crdownload|lock|swp)$/i;
type File = { path: string; size: number; ino: number };

/**
 * Tells new files in the canvas folder from those that were there before. What was seen once is never news again, so a file whose box
 * the user removed gets no other one. It also holds for what arrived while Wanderful was closed.
 */
export class Arrivals {
  /** By path, in `dir`. */
  private passed?: Map<string, File>;
  private dir?: string;
  private stored?: string;
  /** How a new file looked the last time. It counts once it stays the same. */
  private coming = new Map<string, { size: number; mtime: number; hash?: string }>();

  constructor(private db: ProjectDb) {}

  /** Nothing is new in a folder that is looked at for the first time. */
  private async start(dir: string): Promise<boolean> {
    if (this.dir === dir) return !!this.passed;
    const known = JSON.parse((await this.db.note(PASSED)) ?? "{}") as { dir?: string; files?: [string, number, number][] };
    this.dir = dir;
    this.coming.clear();
    this.passed = known.dir === dir ? new Map(known.files!.map(([path, size, ino]) => [path, { path, size, ino }])) : undefined;
    return !!this.passed;
  }
  private async pass(files: readonly File[]): Promise<void> {
    this.passed = new Map(files.map((one) => [one.path, one]));
    const text = JSON.stringify({ dir: this.dir, files: files.map(({ path, size, ino }) => [path, size, ino]) });
    if (text !== this.stored) await this.db.setNote(PASSED, text);
    this.stored = text;
  }
  /** It is switched off. Later it starts with what is there then. */
  async forget(): Promise<void> {
    if (this.stored === undefined && (await this.db.note(PASSED)) === undefined) return;
    await this.db.setNote(PASSED, undefined);
    this.dir = this.stored = this.passed = undefined;
  }

  /**
   * Files that are new, are written to the end and have something in them. They stay new until `isUsed` says that they have a box, or
   * `leave` is called. `isOurs`: Wanderful wrote it, also on another computer.
   */
  async look(folder: CanvasFolder, files: readonly File[], isUsed: (path: string) => boolean, isOurs: (path: string) => boolean): Promise<{ path: string; hash: string }[]> {
    if (!(await this.start(folder.dir))) {
      await this.pass(files);
      return [];
    }
    const now = new Set(files.map(({ path }) => path));
    // Renamed by somebody: the same file, and nothing under its old name any more. The number alone can come back with another file.
    const moved = new Map([...this.passed!.values()].filter(({ path }) => !now.has(path)).map((one) => [one.ino, one.size]));
    const fresh = files.filter(({ path, size, ino }) => !this.passed!.has(path) && moved.get(ino) !== size && !isUsed(path) && !PASSING.test(path) && !isBeside(path) && !holdsSecrets(path) && !path.split("/").includes(CONVERSATIONS) && !isOurs(path));
    const ready: { path: string; hash: string }[] = [];
    const before = this.coming;
    this.coming = new Map();
    for (const { path } of fresh) {
      const glance = folder.glance(path);
      if (!glance) continue;
      const known = before.get(path);
      const same = known?.size === glance.size && known.mtime === glance.mtime;
      const hash = same && glance.size ? (known.hash ?? (await folder.stamp(path).catch(() => undefined))?.hash) : undefined;
      this.coming.set(path, { size: glance.size, mtime: glance.mtime, hash });
      if (hash) ready.push({ path, hash });
    }
    await this.pass(files.filter(({ path }) => !fresh.some((one) => one.path === path)));
    return ready;
  }
  /** These are not new any more. */
  async leave(paths: readonly string[], files: readonly File[]): Promise<void> {
    if (paths.length) await this.pass([...this.passed!.values(), ...files.filter(({ path }) => paths.some((one) => sameName(one) === sameName(path)))]);
  }
}
