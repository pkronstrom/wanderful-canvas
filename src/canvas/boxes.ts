import { basename, dirname, join, relative } from "node:path";
import { Changed, UserError } from "../errors.ts";
import { type Files, imageType, MAX_IMAGE, MAX_NOTE, MAX_SENT, textOf, titleOf } from "../items.ts";
import { BESIDE, isBeside, type NotesChange, writeNotes } from "../pdf-notes.ts";
import { folderIn, isPdf, type Item, type Place } from "../shared.ts";
import type { BoxFile, KeptFile, ProjectDb, TabFolder } from "../store/project-db.ts";
import { isInside, sameFile as sameName } from "../tools/rules.ts";
import { Arrivals } from "./arrivals.ts";
import { CONVERSATIONS, KeptFiles, goesBy } from "./kept-files.ts";
import { CanvasFolder, hashOf, type Stamp } from "./folder.ts";
import { MARK } from "./index-file.ts";
import { fileName, folderName, freeName, keptName } from "./names.ts";

/** Larger files are only in the canvas folder, not also in Wanderful's own storage. */
export const MAX_KEPT = 5_000_000;
/** Files above this are not read, only named. */
const MAX_READ = 50_000_000;
const RENAME_AFTER = 5000;
/** Where a move goes, and where it began, until all files are there. */
const MOVING = "moving";
const MOVED_FROM = "moved-from";
const INDEX = "index";

type Glance = { size: number; mtime: number };
const sameGlance = (a: Glance | undefined, b: Glance | undefined) => a?.size === b?.size && a?.mtime === b?.mtime;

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

export type Host = {
  items: ReadonlyMap<string, Item>;
  /** Stores the version when it is new, and shows the box as it is now. */
  put(item: Item, store: boolean): Promise<void>;
  /** The file of a note goes by its new name now. `before`: its path until then. */
  renamed?(item: Item, before: string): Promise<void>;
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
  /** Boxes whose file could not be moved yet, and the folder where it still is. */
  private stuck = new Set<string>();
  private old?: CanvasFolder;
  /** What is in a folder, read at most once in a round. */
  private walked = new Map<CanvasFolder, ReturnType<CanvasFolder["files"]>>();
  /** Why some boxes have no file, in words for the user. */
  trouble?: string;
  /** The index: where it is, and what it said when it was last written. */
  private index?: string;
  private indexed?: string;

  private constructor(private root: string, private bin: string, private place: Place, private db: ProjectDb, private files: Files, private host: Host, private folder: CanvasFolder, private project: CanvasFolder, readonly talks: KeptFiles, readonly exports: KeptFiles) {
    this.arrivals = new Arrivals(db);
  }

  static async open(root: string, dir: string, place: Place, db: ProjectDb, files: Files, host: Host): Promise<Boxes> {
    const bin = join(dir, "bin");
    const boxes = new Boxes(root, bin, place, db, files, host, CanvasFolder.open(root, place, bin), CanvasFolder.open(root, "expanded", bin), await KeptFiles.open(db, "conversation_file"), await KeptFiles.open(db, "export_file"));
    boxes.index = await db.note(INDEX);
    for (const row of await db.boxFiles()) boxes.rows.set(row.itemId, row);
    for (const { path } of await db.tabFolders()) if (path) boxes.folder.clearParts(path);
    return boxes;
  }

  get dir(): string {
    return this.folder.dir;
  }

  // Boxes of files that were in the project before follow them there, wherever the canvas folder is.
  private at = (row: { mine: boolean; itemId: string }) => (!row.mine ? this.project : this.old && this.stuck.has(row.itemId) ? this.old : this.folder);
  private find(row: BoxFile): Promise<string | undefined> {
    const folder = this.at(row);
    if (!this.walked.has(folder)) this.walked.set(folder, folder.files());
    return folder.find(row.stamp!, this.known(folder), this.walked.get(folder));
  }
  private live = () => [...this.rows.values()].filter((row) => this.host.items.get(row.itemId)?.removed === false);
  private known = (folder: CanvasFolder) => this.live().filter((row) => this.at(row).dir === folder.dir).map((row) => row.path).concat(folder.dir === this.folder.dir ? [...(this.index === undefined ? [] : [this.index]), ...this.talks.paths(), ...this.exports.paths()] : []);
  private item = (row: BoxFile) => this.host.items.get(row.itemId)!;

  /** The real path of a box's file. */
  pathOf(id: string): string | undefined {
    const row = this.rows.get(id);
    return row && join(this.at(row).dir, row.path);
  }

  /** Where a hidden box's file is, also just after somebody moved the folder it is in, and what stays the same about it. */
  traceOf(id: string): { path: string; ino?: number } | undefined {
    const [row, path] = [this.rows.get(id), this.pathOf(id)];
    if (!row || !path) return undefined;
    const ino = row.stamp?.ino;
    if (ino === undefined || this.at(row).exists(row.path)) return { path, ino };
    const moved = this.project.files().find((one) => one.ino === ino)?.path;
    return { path: moved ? join(this.project.dir, moved) : path, ino };
  }

  /** The box that a file in the canvas folder belongs to. Files that were in the project before are the project's. */
  ownerOf(path: string): string | undefined {
    return this.live().find((row) => row.mine && sameName(join(this.at(row).dir, row.path)) === sameName(path))?.itemId;
  }
  /** Every file of the canvas's own, as full paths. */
  ownFiles = () => [...this.live().filter((row) => row.mine).map((row) => join(this.at(row).dir, row.path)), ...[this.folder, this.old].flatMap((folder) => (folder && folder.dir !== this.project.dir ? [folder.dir] : []))];
  /** Files of the project that have a box or are ours, also those in a folder for the canvas. */
  private inUse = () => [...new Map([this.project, this.folder, ...(this.old ? [this.old] : [])].map((one) => [one.dir, one])).values()].flatMap((folder) => this.known(folder).map((path) => relative(this.project.dir, join(folder.dir, path)).replaceAll("\\", "/")));
  /** Whether a box shows a file that was in the project before. */
  isProjects = (id: string) => this.rows.get(id)?.mine === false;
  /** Whether a file of the project can get a box: it has none, and is not in Git's folder or a canvas folder. */
  isFree(path: string): boolean {
    const steps = path.toLowerCase().split("/");
    return !steps.includes(".git") && steps[0] !== ".wanderful" && !this.inUse().some((one) => sameName(one) === sameName(path));
  }

  /** Where a box's file is, from the canvas folder. */
  linkTo(id: string): string | undefined {
    const path = this.pathOf(id);
    return path && relative(this.folder.dir, path);
  }

  /** Where new files of a tab go: nothing for the first one, whose files are at the top. A folder that the user renamed or moved is followed. */
  async folderOf(tab: string): Promise<string | undefined> {
    const all = await this.db.tabFolders();
    const own = all.find((one) => one.tab === tab);
    if (!own || own.first) return undefined;
    if (own.path !== undefined) {
      // One that is there is it, also with another number: a copy on another computer has other ones.
      if (this.folder.folderIno(own.path) !== undefined) return own.path;
      const moved = own.ino === undefined ? undefined : this.folder.findFolder(own.ino);
      if (moved) {
        await this.follows(own, moved);
        return moved;
      }
      // Not made yet, or deleted.
      if (!this.folder.taken(own.path)) return own.path;
    }
    const path = folderName(own.name, (name) => this.folder.taken(name) || all.some((one) => one.path !== undefined && sameName(one.path) === sameName(name)));
    await this.db.setTabFolder({ tab, path });
    return path;
  }
  /** A tab's folder is somewhere else now, with all that is in it. */
  private async follows({ tab, path: before }: TabFolder, path: string): Promise<void> {
    const moved = [...this.rows.values()].filter((row) => this.at(row).dir === this.folder.dir && row.path.startsWith(`${before}/`)).map((row) => ({ ...row, path: `${path}${row.path.slice(before!.length)}` }));
    const there = (one: string) => (one.startsWith(`${before}/`) ? `${path}${one.slice(before!.length)}` : one);
    const [talks, exports] = [this.talks, this.exports].map((files) => files.all().map((one) => ({ ...one, path: there(one.path), aside: one.aside && there(one.aside) }))) as [KeptFile[], KeptFile[]];
    await this.db.setTabFolder({ tab, path, ino: this.folder.folderIno(path) }, moved, { conversation_file: talks, export_file: exports });
    this.talks.follow(talks);
    this.exports.follow(exports);
    this.walked.clear();
    for (const row of moved) {
      this.rows.set(row.itemId, row);
      const item = this.host.items.get(row.itemId);
      if (item) await this.show(item, false, item.problem);
    }
  }
  /** Renames the folder of a tab, if it has one. `next`: where the name has to be free too. */
  async renameFolder(tab: string, name: string, next?: CanvasFolder): Promise<void> {
    if (!(await this.hasFolder(tab))) return;
    const from = (await this.folderOf(tab))!;
    const all = await this.db.tabFolders();
    const up = from.split("/").slice(0, -1).map((step) => `${step}/`).join("");
    const to = `${up}${folderName(name, (wanted) => {
      const path = `${up}${wanted}`;
      if (next?.taken(path)) return true;
      return sameName(path) !== sameName(from) && (this.folder.taken(path) || all.some((one) => one.path !== undefined && sameName(one.path) === sameName(path)));
    })}`;
    if (to === from) return;
    // The folder first: cut off in between, it is found again.
    if (this.folder.folderIno(from) !== undefined) this.folder.rename(from, to);
    await this.follows((await this.db.tabFolders()).find((one) => one.tab === tab)!, to);
  }
  /** Brings the file of a conversation up to date. `text` gets the folder it is in, for its links. */
  async writeTalk(id: string, tab: string, name: string, text: (from: string) => string): Promise<void> {
    const home = await this.folderOf(tab);
    const dir = home ? `${home}/${CONVERSATIONS}` : CONVERSATIONS;
    await this.talks.write(this.folder, id, dir, name, text(dirname(this.talks.pathOf(id) ?? `${dir}/x`)));
    if (home) await this.db.setTabFolder({ tab, path: home, ino: this.folder.folderIno(home) });
  }
  /** Brings what a plugin makes of a tab up to date. */
  async writeExport(id: string, tab: string, { name, text }: { name: string; text: string }, end: string): Promise<void> {
    const home = await this.folderOf(tab);
    await this.exports.write(this.folder, id, home, name.slice(0, -end.length), text, end);
    if (home) await this.db.setTabFolder({ tab, path: home, ino: this.folder.folderIno(home) });
  }
  dropExport = (id: string) => this.exports.away(this.folder, id);
  /** The picture of a tab that is kept up to date, if a plugin makes one. */
  pictureOf = (tab: string) => this.exports.all().find(({ id, path }) => id.startsWith(`${tab} `) && /\.svg$/i.test(path) && this.folder.exists(path))?.path;
  dropTalk = (id: string) => this.talks.away(this.folder, id);
  /** The files in the canvas folder that boxes and conversations have. */
  shown = () => this.known(this.folder);
  hasFolder = async (tab: string) => (await this.db.tabFolders()).some((one) => one.tab === tab && one.path !== undefined);

  /** Writes the index when it says something else now. A `Canvas.md` that is not ours is left alone. */
  async writeIndex(text: string): Promise<void> {
    if (text === this.indexed) return;
    const ours = (path: string) => this.folder.starts(path, MARK);
    if (this.index === undefined || (this.folder.taken(this.index) && !ours(this.index))) {
      this.index = freeName("Canvas.md", (name) => this.folder.taken(name) && !ours(name));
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
    return { ...item, own: row?.mine === true, path: row?.path, stamp: row?.stamp?.hash, problem, layer: row && this.layerOf(row, item) };
  }

  // ---- the notes on a PDF, in a file beside it
  private layers = new Map<string, Glance & { hash: string }>();
  /** What is in that file, as its hash. It is read only when it looks different from before. */
  private layerOf(row: BoxFile, item: Item): string | undefined {
    if (!isPdf(item) || item.removed) return undefined;
    try {
      const glance = this.at(row).glance(`${row.path}${BESIDE}`);
      const known = this.layers.get(row.itemId);
      if (!glance || sameGlance(glance, known)) return glance && known!.hash;
      const found = this.at(row).read(`${row.path}${BESIDE}`);
      if (!found) return undefined;
      this.layers.set(row.itemId, { ...glance, hash: found.stamp.hash });
      return found.stamp.hash;
    } catch (error) {
      if (error instanceof UserError) return undefined;
      throw error;
    }
  }
  private pdfRow(id: string): BoxFile {
    const [row, item] = [this.rows.get(id), this.host.items.get(id)];
    if (!row || !item || item.removed || !isPdf(item)) throw new UserError("This is not a PDF on the canvas.");
    return row;
  }
  /** The text of that file, when there is one. */
  notesOf(id: string): { text: string; hash: string } | undefined {
    const row = this.pdfRow(id);
    const found = this.at(row).read(`${row.path}${BESIDE}`);
    return found && { text: new TextDecoder().decode(found.bytes), hash: found.stamp.hash };
  }
  /** Changes only the notes that are named, so what others wrote there in the meantime stays. */
  async setNotes(id: string, change: NotesChange): Promise<string> {
    const row = this.pdfRow(id);
    if (!this.at(row).exists(row.path)) throw new UserError("The file of this PDF is not there, so its notes were not saved.");
    const text = writeNotes(this.notesOf(id)?.text, basename(row.path), change);
    const { hash } = this.at(row).write(`${row.path}${BESIDE}`, new TextEncoder().encode(text));
    await this.show(this.item(row), false, this.item(row).problem);
    return hash;
  }
  private show = (item: Item, store = false, problem?: Item["problem"]) => this.host.put(this.described(item, problem), store);

  /** What the file of a box should hold, from what is saved. Nothing for links, empty notes and what is not there. */
  private async saved(item: Item): Promise<Uint8Array | undefined> {
    if (item.kind === "note") return item.text ? writeNote(item.text) : undefined;
    return item.file && this.files.read(item.file.hash);
  }

  /**
   * Gives a box its file. The row goes first, so a file that was cut off is written again at the next start.
   * `name`: the name that a note's file came with, which it keeps.
   */
  async add(item: Item, { upgrade = false, name }: { upgrade?: boolean; name?: string } = {}): Promise<void> {
    const bytes = await this.saved(item);
    if (!bytes) return;
    const home = await this.folderOf(item.tab);
    const path = item.kind === "note" ? this.folder.free(name ? keptName(name) : fileName(item.title, ".md"), home) : this.folder.free(item.kind === "link" ? fileName(item.title, ".md") : keptName(item.title), home ? `${home}/files` : "files");
    const row: BoxFile = { itemId: item.id, path, mine: true, ownName: item.kind !== "note" || !!name };
    await this.set(row);
    try {
      await this.set({ ...row, stamp: this.folder.write(path, bytes, true) });
    } catch (error) {
      this.rows.delete(item.id);
      throw error;
    }
    if (home) await this.db.setTabFolder({ tab: item.tab, path: home, ino: this.folder.folderIno(home) });
    // What was there before the upgrade is kept twice, so nothing depends on the new folder alone.
    if (!upgrade) this.keepOnce(item);
  }

  /** Puts the text that was found for a link in its file. What was written there by hand becomes a version first. */
  async fill(next: Item): Promise<void> {
    let row = this.rows.get(next.id);
    if (!row) {
      const before = this.host.items.get(next.id)!;
      await this.show(next, true);
      try {
        await this.add(next);
      } catch (error) {
        await this.show(before, true);
        throw error;
      }
      return this.show(next);
    }
    this.walked.clear();
    const moved = !this.at(row).taken(row.path) && row.stamp && (await this.find(row));
    if (moved) await this.set((row = { ...row, path: moved }));
    const now = this.at(row).read(row.path);
    if (!now && this.at(row).taken(row.path)) throw new UserError("The file of this box cannot be read, so the new text was not saved.");
    let { version } = next;
    if (now && now.stamp.hash !== row.stamp?.hash) {
      await this.adopt(row, now.bytes, now.stamp);
      row = this.rows.get(next.id)!;
      version = this.item(row).version + 1;
    }
    // The file first: cut off in between, it is read again.
    row = { ...row, stamp: this.at(row).write(row.path, (await this.saved(next))!) };
    await this.show({ ...next, version }, true);
    await this.set(row);
    await this.show(this.item(row));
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
  others = () => this.project.others(this.inUse()).filter((path) => !isBeside(path));

  private arrivals: Arrivals;
  private filesHere(): ReturnType<CanvasFolder["files"]> {
    if (!this.walked.has(this.folder)) this.walked.set(this.folder, this.folder.files());
    return this.walked.get(this.folder)!;
  }
  /** A file of the canvas folder, as a path in the project. */
  private inRoot = (path: string) => relative(this.project.dir, join(this.folder.dir, path)).replaceAll("\\", "/");
  /**
   * New files in the canvas folder that should get a box, as paths in the project, each with the tab whose folder it is in. `off`: the
   * user does not want that. A file that went away here and is there again under another name, as after a sync, is followed by its box.
   */
  async arrived(off = false): Promise<{ path: string; tab?: string }[]> {
    if (off) await this.arrivals.forget();
    if (off || this.old) return []; // or files are on their way from another folder
    this.walked.delete(this.folder);
    const used = new Set(this.inUse().map(sameName));
    const ready = await this.arrivals.look(this.folder, this.filesHere(), (path) => used.has(sameName(this.inRoot(path))), (path) => this.folder.starts(path, MARK));
    const tabs = (await this.db.tabFolders()).filter((one) => one.path !== undefined || one.first).sort((a, b) => (b.path?.length ?? 0) - (a.path?.length ?? 0));
    const news: { path: string; tab?: string }[] = [];
    for (const { path, hash } of ready) {
      const same = this.live().filter((row) => row.stamp?.hash === hash);
      const gone = same.find((row) => !this.at(row).exists(row.path));
      if (gone) await this.goTo(gone, gone.mine ? path : this.inRoot(path));
      // Two boxes with the same words help nobody. It gets its own when it says something else, or follows when the other file goes.
      else if (!same.length) news.push({ path: this.inRoot(path), tab: tabs.find((one) => one.path === undefined || path.startsWith(`${one.path}/`))?.tab });
    }
    return news;
  }
  /** These paths of `arrived` have a box now, or stay without one. */
  leave = (paths: readonly string[]) => this.arrivals.leave(paths.map((path) => relative(this.folder.dir, join(this.project.dir, path)).replaceAll("\\", "/")), this.filesHere());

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
      if (next.text) {
        // The words first: cut off in between, the next start writes the file.
        const before = this.host.items.get(next.id)!;
        await this.show(next, true);
        try {
          await this.add(next);
        } catch (error) {
          await this.show(before, true);
          throw error;
        }
      }
    } else {
      let now = this.at(row).read(row.path);
      this.walked.clear();
      const moved = !now && row.stamp && (await this.find(row));
      if (moved) {
        row = { ...row, path: moved };
        await this.set(row);
        now = this.at(row).read(moved);
      }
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

  /** Writes a sketch that was drawn on. `based`: the content that was drawn on. */
  async redraw(next: Item, bytes: Uint8Array, based: string, what = "sketch"): Promise<void> {
    let row = this.rows.get(next.id)!;
    this.walked.clear();
    let now = this.at(row).read(row.path);
    const moved = !now && row.stamp && (await this.find(row));
    if (moved) {
      await this.set((row = { ...row, path: moved }));
      now = this.at(row).read(moved);
    }
    if (now && now.stamp.hash !== based) {
      await this.adopt(row, now.bytes, now.stamp);
      throw new Changed("", now.stamp.hash, what);
    }
    row = { ...row, stamp: this.at(row).write(row.path, bytes) };
    await this.show(next, true);
    await this.set(row);
    await this.show(this.item(row));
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
    const mime = (bytes && imageType(bytes)) || (item.kind === "image" && item.file!.mime !== "image/svg+xml" ? "unknown type" : item.file!.mime);
    const words = (item.kind === "file" || item.kind === "link") && bytes && !isPdf(item) ? textOf(bytes) : undefined;
    const gives = item.kind === "image" ? (bytes && imageType(bytes) && stamp.size <= MAX_IMAGE ? "all" : "name") : words === undefined ? "name" : words.length > MAX_SENT ? "part" : "all";
    if (bytes && stamp.size <= MAX_KEPT) this.files.add(bytes);
    await this.show({ ...item, file: { hash: stamp.hash, mime, size: stamp.size, chars: words?.length }, small: item.kind === "link" ? item.small : undefined, gives, version: item.version + 1 }, true);
    await this.set({ ...row, stamp });
    await this.show(this.item(row));
  }

  remove(id: string): void {
    const row = this.rows.get(id);
    if (row?.mine) this.at(row).toBin(id, row.path);
  }

  /**
   * Takes the file of a box along from the folder of the canvas it was on. One that the user put somewhere else stays there, and so does one
   * that cannot be moved: the box follows it where it is. Gives whether it is where it should be.
   */
  async bring(id: string, from: string): Promise<boolean> {
    const [row, item] = [this.rows.get(id), this.host.items.get(id)!];
    if (!row?.mine || !row.stamp || this.stuck.has(id) || !this.folder.exists(row.path)) return true;
    const homeOf = async (tab: string) => [await this.folderOf(tab), item.kind !== "note" && "files"].filter(Boolean).join("/");
    const [old, next] = [await homeOf(from), await homeOf(item.tab)];
    // Looked up again: the folder may have been followed just now.
    const { path: at } = this.rows.get(id)!;
    if (old === next || at.split("/").slice(0, -1).join("/") !== old) return true;
    try {
      const path = this.folder.free(basename(at), next || undefined);
      this.folder.rename(at, path);
      await this.set({ ...this.rows.get(id)!, path });
      this.folder.bringNotes(at, path);
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      return false;
    }
    const home = await this.folderOf(item.tab);
    if (home) await this.db.setTabFolder({ tab: item.tab, path: home, ino: this.folder.folderIno(home) });
    return true;
  }
  /** Gives a copy of a PDF the notes that are on the first one. */
  copyNotes(from: string, to: string): void {
    const [found, row] = [this.notesOf(from), this.rows.get(to)];
    if (found && row) this.at(row).write(`${row.path}${BESIDE}`, new TextEncoder().encode(found.text));
  }

  /** Where the file of a removed box is now. */
  binned(id: string): string | undefined {
    const row = this.rows.get(id);
    return row?.mine ? this.folder.binPath(id, row.path) : undefined;
  }

  async restore(item: Item): Promise<void> {
    await this.folderOf(item.tab); // it may be somewhere else by now
    const row = this.rows.get(item.id);
    if (!row) return this.add(item);
    if (!row.mine) {
      if (!this.isFree(row.path)) throw new UserError("Another box shows this file already.");
      return;
    }
    this.stuck.delete(item.id);
    const path = this.folder.fromBin(item.id, row.path);
    if (path) return this.set({ ...row, path, stamp: row.stamp && { ...row.stamp, ino: this.folder.glance(path)?.ino } });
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
    this.walked.clear();
    if (this.trouble && this.rounds % 15 === 0) await this.settleAll();
    let unsure = false;
    for (const row of this.live()) {
      if (!row.stamp) continue;
      try {
        unsure = (await this.look(row)) || unsure;
        const item = this.item(row);
        if (isPdf(item) && item.layer !== this.layerOf(this.rows.get(row.itemId)!, item)) await this.show(item, false, item.problem);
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
      // From before this was stored.
      if (row.stamp!.ino === undefined) await this.set({ ...row, stamp: { ...row.stamp!, ino: glance.ino } });
      if (item.problem) await this.show(item);
      return false;
    }
    const again = this.seen.has(row.itemId) && sameGlance(this.seen.get(row.itemId), glance);
    this.seen.set(row.itemId, glance);
    if (!glance) {
      // Searching reads the whole folder, so for one that stays away it is done only now and then.
      // Not at the first miss: some programs move the old file aside for a moment while they save.
      if (again && (!item.problem || this.rounds % 15 === 0)) {
        const path = await this.find(row);
        if (path) {
          await this.goTo(row, path);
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

  /** The file of a box is somewhere else now, or has another name. */
  private async goTo(row: BoxFile, path: string): Promise<void> {
    const item = this.item(row);
    this.seen.delete(row.itemId);
    this.at(row).bringNotes(row.path, path);
    const title = item.kind === "note" || basename(path) === basename(row.path) ? item.title : basename(path);
    await this.set({ ...row, path, ownName: row.ownName || (basename(path) !== basename(row.path) && !goesBy(path, item.title)) });
    await this.show({ ...item, title, version: item.version + (title === item.title ? 0 : 1) }, title !== item.title);
  }

  /** A note's file goes by its first line, once the user has stopped typing. */
  private async rename(): Promise<void> {
    for (const [id, at] of this.edited) {
      if (Date.now() - at < RENAME_AFTER) continue;
      this.edited.delete(id);
      const [row, item] = [this.rows.get(id), this.host.items.get(id)];
      if (!row?.stamp || !item?.text.trim() || item.removed || item.problem || row.ownName || !row.mine || this.stuck.has(id) || goesBy(row.path, item.title)) continue;
      const path = this.folder.free(fileName(item.title, ".md"), row.path.split("/").slice(0, -1).join("/") || undefined, row.path);
      try {
        this.folder.rename(row.path, path);
      } catch {
        continue; // gone or locked just now. The name is not worth an error.
      }
      await this.set({ ...row, path });
      await this.show(item);
      await this.host.renamed?.(this.host.items.get(id)!, row.path);
    }
  }

  /** Brings the folder and what we know of it together after a start: an older canvas, a crash, or a move that was cut off. */
  async settle(): Promise<void> {
    if ((await this.db.note(MOVING)) !== undefined) {
      if ((await this.db.note(MOVING)) === this.place) await this.moveAll();
      else await this.forgetMove();
    }
    for (const row of this.rows.values()) {
      const item = this.host.items.get(row.itemId);
      // Removed just before a crash. One that is in the bin has nothing of ours left here.
      // One that went to the Trash and is here again was put back by the user.
      if (item?.removed && !item.trashed && row.mine && row.stamp && !this.folder.inBin(row.itemId, row.path) && !this.known(this.folder).some((one) => sameName(one) === sameName(row.path)) && (await this.folder.stamp(row.path).catch(() => undefined))?.hash === row.stamp.hash)
        this.folder.toBin(row.itemId, row.path);
    }
    await this.settleAll();
  }

  /** Gives every box its file that has none yet. Goes on when one cannot be written, and tries again later. */
  private async settleAll(): Promise<void> {
    this.trouble = undefined;
    for (const known of [...this.host.items.values()]) {
      if (known.removed) continue;
      try {
        await this.settleOne(known);
      } catch (error) {
        if (!(error instanceof UserError)) throw error;
        this.trouble ??= error.message;
      }
    }
  }
  private async settleOne(known: Item): Promise<void> {
    if (this.rows.get(known.id)?.stamp && this.rounds) return; // a later try
    // Titles from before Markdown was shown still have its signs in them, and would become the file's name.
    const title = known.kind === "note" ? titleOf("note", known.text) : known.title;
    const item = { ...known, title };
    if (title !== known.title) await this.show(item, true);
    const row = this.rows.get(item.id);
    if (row?.stamp) {
      const glance = row.stamp.ino === undefined ? this.at(row).glance(row.path) : undefined;
      if (glance && sameGlance(glance, row.stamp)) await this.set({ ...row, stamp: { ...row.stamp, ino: glance.ino } });
      if (!row.ownName) this.edited.set(item.id, 0);
    } else {
      const bytes = await this.saved(item);
      const there = row && bytes && this.folder.read(row.path);
      // Written just before a crash. With other words in it, it belongs to somebody else.
      if (row && there && there.stamp.hash === hashOf(bytes)) await this.set({ ...row, stamp: there.stamp });
      else await this.add(item, { upgrade: true });
    }
    await this.show(item);
  }

  /** Changes where the canvas folder is. `store` remembers the new place; cut off after that, the next start goes on. */
  async move(place: Place, store: () => Promise<void>): Promise<void> {
    if (place === this.place) return;
    const next = CanvasFolder.open(this.root, place, this.bin); // or it says why not, before anything has changed
    await this.check(true); // what is in the files now is saved first
    // Files that an earlier move left behind go first, unless they are where it goes now.
    if (this.old && this.old.dir !== next.dir && (await this.moveAll()).length) throw new UserError("Some files could not be moved the last time and are still where they were. Close what uses them, and try again.");
    const all = await this.db.tabFolders();
    if (this.place === "expanded" && all.some(({ path }) => path !== undefined && sameName(path.split("/")[0]!) === sameName(folderIn(place)))) throw new UserError(`A canvas has its files in “${folderIn(place)}”. Choose another name.`);
    // Never into a folder of the project that has the same name.
    for (const { tab, name, path } of all) if (path !== undefined && next.taken(path)) await this.renameFolder(tab, name, next);
    await this.db.setNote(MOVED_FROM, this.place);
    await this.db.setNote(MOVING, place);
    await store();
    this.place = place;
    this.folder = next;
    const left = await this.moveAll();
    if (left.length) throw new UserError(`The canvas was moved, but not ${left.map((path) => `“${basename(path)}”`).slice(0, 3).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""}. Wanderful tries again when it starts the next time.`);
  }

  private async forgetMove(): Promise<void> {
    await this.db.setNote(MOVING, undefined);
    await this.db.setNote(MOVED_FROM, undefined);
  }
  /** Gives the files that could not be moved. Those stay in use where they are. */
  private async moveAll(): Promise<string[]> {
    // Before there were more than two places, only the other one could be meant.
    const began = ((await this.db.note(MOVED_FROM)) as Place | undefined) ?? (this.place === "expanded" ? "contained" : "expanded");
    const from = CanvasFolder.open(this.root, began, this.bin);
    this.stuck.clear();
    this.old = from;
    const left: string[] = [];
    // The folder that they leave can be inside the one they go to, and what is still in there has not moved.
    const here = () => this.folder.files().filter(({ path }) => !isInside(from.dir, join(this.folder.dir, path)) || isInside(from.dir, this.folder.dir));
    for (const row of this.live()) {
      if (!row.mine || !row.stamp) continue;
      try {
        const there = await this.folder.stamp(row.path);
        const same = there?.hash === row.stamp.hash && (row.stamp.ino === undefined ? !from.exists(row.path) : there.ino === row.stamp.ino);
        // Moved just before a crash, maybe under another name because this one was taken.
        const path = same ? row.path : ((await this.folder.find(row.stamp, this.known(this.folder).filter((one) => one !== row.path), here())) ?? (from.exists(row.path) ? this.folder.take(from, row.path) : undefined));
        if (!path) continue;
        await this.set({ ...row, path, stamp: { ...row.stamp, ino: this.folder.glance(path)?.ino } });
      } catch (error) {
        if (!(error instanceof UserError)) throw error;
        this.stuck.add(row.itemId);
        left.push(row.path);
      }
      await this.show(this.item(row));
    }
    for (const files of [this.talks, this.exports]) for (const row of files.all()) {
      try {
        await files.take(this.folder, from, row);
      } catch (error) {
        if (!(error instanceof UserError)) throw error;
        left.push(row.path);
      }
    }
    if (this.index !== undefined) from.drop(this.index, MARK);
    this.index = this.indexed = undefined;
    await this.db.setNote(INDEX, undefined);
    const tabs = (await this.db.tabFolders()).filter((one) => one.path !== undefined);
    for (const { tab, path } of tabs) {
      const ino = this.folder.folderIno(path!);
      await this.db.setTabFolder({ tab, path: ino === undefined && !left.length ? undefined : path, ino });
    }
    if (left.length) return left;
    from.leave(tabs.map((one) => one.path!));
    this.old = undefined;
    await this.forgetMove();
    return left;
  }
}
