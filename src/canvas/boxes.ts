import { basename, join, relative } from "node:path";
import { Changed, UserError } from "../errors.ts";
import { type Files, imageType, MAX_IMAGE, MAX_NOTE, MAX_SENT, textOf, titleOf } from "../items.ts";
import type { Item, Place } from "../shared.ts";
import type { BoxFile, ProjectDb } from "../store/project-db.ts";
import { sameFile as sameName } from "../tools/rules.ts";
import { CanvasFolder, hashOf, type Stamp } from "./folder.ts";
import { MARK } from "./index-file.ts";
import { fileName, freeName, keptName } from "./names.ts";

/** Larger files are only in the canvas folder, not also in Wanderful's own storage. */
export const MAX_KEPT = 5_000_000;
/** Files above this are not read, only named. */
const MAX_READ = 50_000_000;
const RENAME_AFTER = 5000;
const MOVING = "moving";
const INDEX = "index";

type Glance = { size: number; mtime: number };
const sameGlance = (a: Glance | undefined, b: Glance | undefined) => a?.size === b?.size && a?.mtime === b?.mtime;
const other = (place: Place): Place => (place === "expanded" ? "contained" : "expanded");

/** The words of a note's file, with plain line endings. */
export function readNote(bytes: Uint8Array): string | undefined {
  const text = textOf(bytes);
  return text !== undefined && text.length <= MAX_NOTE ? text.replaceAll("\r\n", "\n") : undefined;
}
/** Words as bytes, with the line endings and the mark at the start that the file has now. */
export function writeNote(text: string, before?: Uint8Array): Uint8Array {
  const old = before && new TextDecoder("utf-8", { ignoreBOM: true }).decode(before);
  const windows = old ? old.split("\r\n").length - 1 > old.split(/(?<!\r)\n/).length - 1 : false;
  return new TextEncoder().encode((old?.startsWith("\ufeff") ? "\ufeff" : "") + (windows ? text.replaceAll("\n", "\r\n") : text));
}

/** Whether a file already goes by this title, also with a number after it. */
const namedAfter = (path: string, title: string) => {
  const [stem, wanted] = [basename(path).replace(/\.md$/i, ""), fileName(title, "")];
  return stem === wanted || (stem.startsWith(`${wanted} `) && /^\d+$/.test(stem.slice(wanted.length + 1)));
};

export type Host = {
  items: ReadonlyMap<string, Item>;
  /** Stores the version when it is new, and shows the box as it is now. */
  put(item: Item, store: boolean): Promise<void>;
};

/**
 * Which file belongs to which box. The file wins: what another program does to it becomes a new version of the box.
 * Everything here runs one at a time, in the project's line.
 */
export class Boxes {
  private rows = new Map<string, BoxFile>();
  /** How a file looked at the last check, while that was not what we know of it. */
  private seen = new Map<string, Glance | undefined>();
  /** How a file looked that could not be shown, so it is not read again and again. */
  private bad = new Map<string, Glance>();
  private edited = new Map<string, number>();
  /** Versions that another program wrote. An edit here does not replace them. */
  private foreign = new Map<string, number>();
  private rounds = 0;
  /** The index: where it is, and what it said when it was last written. */
  private index?: string;
  private indexed?: string;

  private constructor(private root: string, private bin: string, private place: Place, private db: ProjectDb, private files: Files, private host: Host, private folder: CanvasFolder, private project: CanvasFolder) {}

  static async open(root: string, dir: string, place: Place, db: ProjectDb, files: Files, host: Host): Promise<Boxes> {
    const bin = join(dir, "bin");
    const boxes = new Boxes(root, bin, place, db, files, host, CanvasFolder.open(root, place, bin), CanvasFolder.open(root, "expanded", bin));
    boxes.index = await db.note(INDEX);
    for (const row of await db.boxFiles()) boxes.rows.set(row.itemId, row);
    return boxes;
  }

  get dir(): string {
    return this.folder.dir;
  }

  // Boxes of files that were in the project before follow them there, wherever the canvas folder is.
  private at = (row: { mine: boolean }) => (row.mine ? this.folder : this.project);
  private live = () => [...this.rows.values()].filter((row) => this.host.items.get(row.itemId)?.removed === false);
  private known = (folder: CanvasFolder) => this.live().filter((row) => this.at(row).dir === folder.dir).map((row) => row.path).concat(this.index !== undefined && folder.dir === this.folder.dir ? [this.index] : []);
  private item = (row: BoxFile) => this.host.items.get(row.itemId)!;

  /** The real path of a box's file. */
  pathOf(id: string): string | undefined {
    const row = this.rows.get(id);
    return row && join(this.at(row).dir, row.path);
  }

  /** Where a box's file is, from the canvas folder. */
  linkTo(id: string): string | undefined {
    const path = this.pathOf(id);
    return path && relative(this.folder.dir, path);
  }

  /** Writes the index when it says something else now. A `Canvas.md` that is not ours is left alone. */
  async writeIndex(text: string): Promise<void> {
    if (text === this.indexed) return;
    const ours = (path: string) => this.folder.starts(path, MARK);
    if (this.index === undefined || (this.folder.exists(this.index) && !ours(this.index))) {
      this.index = freeName("Canvas.md", (name) => this.folder.glance(name) !== undefined && !ours(name));
      await this.db.setNote(INDEX, this.index);
    }
    const bytes = new TextEncoder().encode(text);
    if (this.folder.read(this.index)?.stamp.hash !== hashOf(bytes)) this.folder.write(this.index, bytes);
    this.indexed = text;
  }

  private async set(row: BoxFile): Promise<void> {
    await this.db.setBoxFile(row);
    this.rows.set(row.itemId, row);
  }
  /** A box with what is known of its file. */
  described(item: Item, problem?: Item["problem"]): Item {
    const row = this.rows.get(item.id);
    return { ...item, path: row?.path, stamp: row?.stamp?.hash, problem };
  }
  private show = (item: Item, store = false, problem?: Item["problem"]) => this.host.put(this.described(item, problem), store);

  /** What the file of a box should hold, from what is saved. Nothing for links, empty notes and what is not there. */
  private async saved(item: Item): Promise<Uint8Array | undefined> {
    if (item.kind === "note") return item.text ? writeNote(item.text) : undefined;
    return item.file && this.files.read(item.file.hash);
  }

  /** Gives a box its file. The row goes first, so a file that was cut off is written again at the next start. */
  async add(item: Item): Promise<void> {
    const bytes = await this.saved(item);
    if (!bytes) return;
    const path = item.kind === "note" ? this.folder.free(fileName(item.title, ".md")) : this.folder.free(keptName(item.title), "files");
    const row: BoxFile = { itemId: item.id, path, mine: true, ownName: item.kind !== "note" };
    await this.set(row);
    try {
      await this.set({ ...row, stamp: this.folder.write(path, bytes, true) });
    } catch (error) {
      this.rows.delete(item.id);
      throw error;
    }
    this.keepOnce(item);
  }

  /** Makes a box follow a file that is already in the project. */
  async follow(id: string, path: string): Promise<void> {
    await this.set({ itemId: id, path, stamp: await this.project.stamp(path), mine: false, ownName: true });
  }
  /** A file of the project. Without `bytes` it is too large to be read. */
  async inProject(path: string): Promise<{ stamp: Stamp; bytes?: Uint8Array } | undefined> {
    const glance = this.project.glance(path);
    if (glance && glance.size <= MAX_READ) return this.project.read(path);
    const stamp = await this.project.stamp(path);
    return stamp && { stamp };
  }
  /** Files in the project that no box shows. */
  others = () => this.project.others(this.known(this.project));

  /** Drops our own copy of a large file, once the one in the folder is certain. */
  private keepOnce(item: Item): void {
    const row = this.rows.get(item.id);
    if (item.file && item.file.size > MAX_KEPT && row?.stamp?.hash === item.file.hash && sameGlance(this.at(row).glance(row.path), row.stamp)) this.files.drop(item.file.hash);
  }

  /** A large file, from the folder. */
  async byHash(hash: string): Promise<Uint8Array | undefined> {
    const row = this.live().find((row) => row.stamp?.hash === hash);
    const found = row && this.at(row).read(row.path);
    return found?.stamp.hash === hash ? found.bytes : undefined;
  }

  wroteElsewhere = (item: Item) => this.foreign.get(item.id) === item.version;

  /** Writes a changed note. `based`: the content the change was made to. */
  async edit(next: Item, based: string | undefined): Promise<void> {
    let row = this.rows.get(next.id);
    if (!row) {
      if (next.text) await this.add(next);
    } else {
      const now = this.at(row).read(row.path);
      if (now && now.stamp.hash !== (based ?? row.stamp?.hash)) {
        await this.adopt(row, now.bytes, now.stamp);
        const item = this.item(row);
        if (item.problem) throw new UserError("This file was changed in another program and is no longer a note that can be shown. What you wrote was not saved.");
        // Line endings alone are not somebody's words.
        if (item.text !== next.text) throw new Changed(item.text, now.stamp.hash);
        return;
      }
      row = { ...row, stamp: this.at(row).write(row.path, writeNote(next.text, now?.bytes)) };
    }
    this.edited.set(next.id, Date.now());
    await this.show(next, true);
    if (row) await this.set(row);
    await this.show(this.host.items.get(next.id)!);
  }

  /** Takes over what another program wrote, as a new version. */
  private async adopt(row: BoxFile, bytes: Uint8Array | undefined, stamp: Stamp): Promise<void> {
    const item = this.item(row);
    if (item.kind === "note") {
      const text = bytes && readNote(bytes);
      if (text === undefined) return this.show(item, false, "unreadable");
      // The version before the stamp: cut off in between, the file is only read once more.
      if (text !== item.text) {
        this.edited.set(item.id, Date.now());
        this.foreign.set(item.id, item.version + 1);
        await this.show({ ...item, text, title: titleOf("note", text), gives: text.length > MAX_SENT ? "part" : "all", version: item.version + 1 }, true);
      }
      await this.set({ ...row, stamp });
      return this.show(this.item(row));
    }
    if (item.file?.hash === stamp.hash) {
      await this.set({ ...row, stamp });
      return this.show(item);
    }
    const mime = (bytes && imageType(bytes)) || (item.kind === "image" ? "unknown type" : item.file!.mime);
    const words = item.kind === "file" && bytes ? textOf(bytes) : undefined;
    const gives = item.kind === "image" ? (bytes && imageType(bytes) && stamp.size <= MAX_IMAGE ? "all" : "name") : words === undefined ? "name" : words.length > MAX_SENT ? "part" : "all";
    if (bytes && stamp.size <= MAX_KEPT) this.files.add(bytes);
    await this.show({ ...item, file: { hash: stamp.hash, mime, size: stamp.size }, small: undefined, gives, version: item.version + 1 }, true);
    await this.set({ ...row, stamp });
    await this.show(this.item(row));
  }

  remove(id: string): void {
    const row = this.rows.get(id);
    if (row?.mine) this.folder.toBin(id, row.path);
  }

  async restore(item: Item): Promise<void> {
    const row = this.rows.get(item.id);
    if (!row) return this.add(item);
    if (!row.mine) return;
    const path = this.folder.fromBin(item.id, row.path);
    if (path) return this.set({ ...row, path });
    if (!this.folder.exists(row.path) || this.known(this.folder).some((one) => sameName(one) === sameName(row.path))) await this.add(item);
  }

  /** Writes the last saved version of a file that is gone. */
  async recover(id: string): Promise<void> {
    const item = this.host.items.get(id);
    if (!item || item.removed || item.problem !== "missing") throw new UserError("Its file is already there.");
    const bytes = item.kind === "note" ? writeNote(item.text) : await this.saved(item);
    if (!bytes) throw new UserError("Large files are kept only in the folder, so this one cannot be brought back.");
    const row = this.rows.get(id)!;
    await this.set({ ...row, stamp: this.at(row).write(row.path, bytes, true) });
    await this.show(item);
  }

  /** Looks for what other programs did. `now`: a question is about to be sent, so nothing is left for the next round. */
  async check(now = false): Promise<void> {
    this.rounds++;
    let unsure = false;
    for (const row of this.live()) {
      if (!row.stamp) continue;
      try {
        unsure = (await this.look(row)) || unsure;
      } catch (error) {
        if (!(error instanceof UserError)) throw error;
        if (this.item(row).problem !== "unreadable") await this.show(this.item(row), false, "unreadable");
      }
    }
    if (now && unsure) {
      await Bun.sleep(60);
      return this.check();
    }
    await this.rename();
  }

  /** Whether it has to be looked at once more, because a program may still be writing it. */
  private async look(row: BoxFile): Promise<boolean> {
    const folder = this.at(row);
    const item = this.item(row);
    const glance = folder.glance(row.path);
    if (glance && sameGlance(glance, row.stamp)) {
      this.seen.delete(row.itemId);
      if (item.problem) await this.show(item);
      return false;
    }
    const again = this.seen.has(row.itemId) && sameGlance(this.seen.get(row.itemId), glance);
    this.seen.set(row.itemId, glance);
    if (!glance) {
      // Searching reads the whole folder, so for one that stays away it is done only now and then.
      if (!again || !item.problem || this.rounds % 15 === 0) {
        const path = await folder.find(row.stamp!, this.known(folder));
        if (path) {
          this.seen.delete(row.itemId);
          const title = item.kind === "note" || basename(path) === basename(row.path) ? item.title : basename(path);
          await this.set({ ...row, path, ownName: row.ownName || (basename(path) !== basename(row.path) && !namedAfter(path, item.title)) });
          await this.show({ ...item, title, version: item.version + (title === item.title ? 0 : 1) }, title !== item.title);
          return false;
        }
      }
      if (again && !item.problem) await this.show(item, false, "missing");
      return !again;
    }
    if (!again) return true;
    // It was read like this before, and it is still not a note.
    if (item.problem === "unreadable" && sameGlance(this.bad.get(row.itemId), glance)) return false;
    this.bad.set(row.itemId, glance);
    const found = glance.size <= MAX_READ ? folder.read(row.path) : undefined;
    const stamp = found?.stamp ?? (await folder.stamp(row.path));
    if (stamp) await this.adopt(row, found?.bytes, stamp);
    return false;
  }

  /** A note's file goes by its first line, once the user has stopped typing. */
  private async rename(): Promise<void> {
    for (const [id, at] of this.edited) {
      if (Date.now() - at < RENAME_AFTER) continue;
      this.edited.delete(id);
      const [row, item] = [this.rows.get(id), this.host.items.get(id)];
      if (!row?.stamp || !item?.text.trim() || item.removed || item.problem || row.ownName || !row.mine || namedAfter(row.path, item.title)) continue;
      const path = this.folder.free(fileName(item.title, ".md"), row.path.split("/").slice(0, -1).join("/") || undefined, row.path);
      try {
        this.folder.rename(row.path, path);
      } catch {
        continue; // gone or locked just now. The name is not worth an error.
      }
      await this.set({ ...row, path });
      await this.show(item);
    }
  }

  /** Brings the folder and what we know of it together after a start: an older canvas, a crash, or a move that was cut off. */
  async settle(): Promise<void> {
    if ((await this.db.note(MOVING)) !== undefined) {
      if ((await this.db.note(MOVING)) === this.place) await this.moveAll();
      else await this.db.setNote(MOVING, undefined);
    }
    for (const row of this.rows.values()) {
      const item = this.host.items.get(row.itemId);
      // Removed just before a crash. One that is in the bin has nothing of ours left here.
      if (item?.removed && row.mine && row.stamp && !this.folder.inBin(row.itemId, row.path) && !this.known(this.folder).some((one) => sameName(one) === sameName(row.path)) && (await this.folder.stamp(row.path))?.hash === row.stamp.hash)
        this.folder.toBin(row.itemId, row.path);
    }
    for (const known of [...this.host.items.values()]) {
      if (known.removed) continue;
      // Titles from before Markdown was shown still have its signs in them, and would become the file's name.
      const title = known.kind === "note" ? titleOf("note", known.text) : known.title;
      const item = { ...known, title };
      if (title !== known.title) await this.show(item, true);
      const row = this.rows.get(item.id);
      if (row?.stamp) {
        if (!row.ownName) this.edited.set(item.id, 0);
      } else {
        const bytes = await this.saved(item);
        const there = row && bytes && this.folder.read(row.path);
        // Written just before a crash. With other words in it, it belongs to somebody else.
        if (row && there && there.stamp.hash === hashOf(bytes)) await this.set({ ...row, stamp: there.stamp });
        else await this.add(item);
      }
      this.keepOnce(item);
      await this.show(item);
    }
  }

  /** Changes where the canvas folder is. `store` remembers the new place; cut off after that, the next start goes on. */
  async move(place: Place, store: () => Promise<void>): Promise<void> {
    if (place === this.place) return;
    const next = CanvasFolder.open(this.root, place, this.bin); // or it says why not, before anything has changed
    await this.db.setNote(MOVING, place);
    await store();
    this.place = place;
    this.folder = next;
    await this.moveAll();
  }

  private async moveAll(): Promise<void> {
    const from = CanvasFolder.open(this.root, other(this.place), this.bin);
    for (const row of this.live()) {
      if (!row.mine || !row.stamp) continue;
      let path: string | undefined;
      if (from.exists(row.path)) path = this.folder.take(from, row.path);
      // Moved just before a crash, maybe under another name because this one was taken.
      else if ((await this.folder.stamp(row.path))?.hash !== row.stamp.hash) path = await this.folder.find(row.stamp, this.known(this.folder));
      if (!path) continue;
      await this.set({ ...row, path });
      await this.show(this.item(row));
    }
    if (this.index !== undefined) from.drop(this.index, MARK);
    this.index = this.indexed = undefined;
    await this.db.setNote(INDEX, undefined);
    from.leave();
    await this.db.setNote(MOVING, undefined);
  }
}
