import { basename, dirname } from "node:path";
import type { ConversationFile, ProjectDb } from "../store/project-db.ts";
import { type CanvasFolder, hashOf } from "./folder.ts";
import { fileName } from "./names.ts";

export const CONVERSATIONS = "conversations";
const nameOf = (path: string) => basename(path).replace(/\.md$/i, "");
/** Whether a file already goes by this name, also with a number after it. */
export const goesBy = (path: string, title: string) => {
  const [stem, wanted] = [nameOf(path), fileName(title, "")];
  return stem === wanted || (stem.startsWith(`${wanted} `) && /^\d+$/.test(stem.slice(wanted.length + 1)));
};

/** Which file shows which conversation. Wanderful writes them, and what others write there is kept beside them. */
export class ConversationFiles {
  private rows = new Map<string, ConversationFile>();
  private constructor(private db: ProjectDb) {}
  static async open(db: ProjectDb): Promise<ConversationFiles> {
    const files = new ConversationFiles(db);
    for (const row of await db.conversationFiles()) files.rows.set(row.id, row);
    return files;
  }

  all = () => [...this.rows.values()];
  paths = () => this.all().flatMap(({ path, aside }) => (aside ? [path, aside] : [path]));
  pathOf = (id: string) => this.rows.get(id)?.path;
  /** The database knows already. */
  follow(rows: readonly ConversationFile[]): void {
    for (const row of rows) this.rows.set(row.id, row);
  }
  async set(row: ConversationFile): Promise<ConversationFile> {
    await this.db.setConversationFile(row);
    this.rows.set(row.id, row);
    return row;
  }

  /** Finds out where the user put it. */
  private async look(folder: CanvasFolder, row: ConversationFile): Promise<ConversationFile> {
    if (!row.stamp || folder.exists(row.path)) return row;
    const path = await folder.find(row.stamp, this.paths());
    return path ? this.set({ ...row, path, moved: true }) : row;
  }

  /** Brings the file up to date. `dir`: where it goes, unless the user put it somewhere else. */
  async write(folder: CanvasFolder, id: string, dir: string, name: string, text: string): Promise<void> {
    const bytes = new TextEncoder().encode(text);
    const hash = hashOf(bytes);
    // Also when the user deleted it: it comes back when there is something new in it.
    if (this.rows.get(id)?.stamp?.hash === hash) return;
    // The row first: cut off after this, the file is still known to be ours.
    let row = this.rows.get(id) ?? (await this.set({ id, path: folder.free(fileName(name, ".md"), dir), moved: false }));
    row = await this.look(folder, row);
    const there = folder.exists(row.path);
    if (!row.moved && (dirname(row.path) !== dir || !goesBy(row.path, name) || (!there && folder.taken(row.path)))) {
      const path = folder.free(fileName(name, ".md"), dir, there ? row.path : undefined);
      if (there) folder.rename(row.path, path);
      row = await this.set({ ...row, path });
    }
    const now = folder.read(row.path);
    if (now && now.stamp.hash !== hash && now.stamp.hash !== row.stamp?.hash) {
      // Only the latest is kept beside it. The one before goes to the bin.
      if (row.aside) folder.toBin(`${id}-aside`, row.aside);
      const aside = folder.free(`${nameOf(row.path)} (changed elsewhere).md`, dirname(row.path) === "." ? undefined : dirname(row.path));
      row = await this.set({ ...row, aside });
      folder.rename(row.path, aside);
    }
    await this.set({ ...row, stamp: now?.stamp.hash === hash ? now.stamp : folder.write(row.path, bytes) });
  }

  /** Takes it away, and what was kept beside it too: that can hold the same words. What somebody changed goes to the bin. */
  async away(folder: CanvasFolder, id: string): Promise<void> {
    const known = this.rows.get(id);
    if (!known) return;
    const row = await this.look(folder, known);
    if (folder.exists(row.path) && !(row.stamp && folder.dropSame(row.path, row.stamp.hash))) folder.toBin(id, row.path);
    if (row.aside) folder.toBin(`${id}-aside`, row.aside);
    await this.db.dropConversationFile(id);
    this.rows.delete(id);
    if (basename(dirname(row.path)) === CONVERSATIONS) folder.dropEmpty(dirname(row.path));
  }

  /** Brings one along to another canvas folder. */
  async take(to: CanvasFolder, from: CanvasFolder, row: ConversationFile): Promise<void> {
    const path = from.exists(row.path) ? to.take(from, row.path) : row.path;
    const aside = row.aside && from.exists(row.aside) ? to.take(from, row.aside) : row.aside;
    await this.set({ ...row, path, aside, stamp: row.stamp && { ...row.stamp, ino: to.glance(path)?.ino } });
  }
}
