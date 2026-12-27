import type { Stamp } from "../canvas/folder.ts";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openSqlite, type SqliteDatabase, type SqliteExecutor } from "../engine/sqlite.ts";
import type { Given } from "../items.ts";
import type { LinkCard } from "../plugin-api.ts";
import type { Tab, ExchangeState, FileRef, Frame, Item, ItemKind, Mark, Mode, ModelRef, NodeLayout, Part, Relation, SeenItem, Tint, Tokens, Told, UsedSkill } from "../shared.ts";
import { privateDir } from "./paths.ts";
import { schemaVersion, type Upgrade, upgrade } from "./upgrade.ts";

/** The file that shows a conversation. Without a stamp it was not written yet. */
/** A file that shows a conversation, or what a plugin made of a tab. */
export type KeptFile = { id: string; path: string; stamp?: BoxFile["stamp"]; moved: boolean; aside?: string };
/** `path`: not there until the tab has its first file, and never for the first tab. */
export type TabFolder = { tab: string; name: string; first: boolean; path?: string; ino?: number };
/** `mine`: Wanderful made the file. `ownName`: the user named it, so it is never renamed. */
export type BoxFile = { itemId: string; path: string; stamp?: Stamp; mine: boolean; ownName: boolean };

const UPGRADES: Upgrade[] = [
  (tx) =>
    tx.exec(`
      CREATE TABLE person (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
      CREATE TABLE map (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES person) STRICT;
      CREATE TABLE conversation (
        id TEXT PRIMARY KEY,
        map_id TEXT NOT NULL REFERENCES map,
        name TEXT NOT NULL,
        engine_id INTEGER NOT NULL,
        head_id TEXT REFERENCES exchange,
        working_copy TEXT NOT NULL,
        model TEXT,
        instructions_hash TEXT NOT NULL,
        allow_changes INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL REFERENCES person,
        created_at INTEGER NOT NULL
      ) STRICT;
      -- One question and everything until the agent is done. Never changes once closed_at is set.
      CREATE TABLE exchange (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversation,
        parent_id TEXT REFERENCES exchange,
        number INTEGER NOT NULL,
        question TEXT NOT NULL,
        state TEXT NOT NULL,
        parts TEXT NOT NULL DEFAULT '[]',
        error TEXT,
        tokens TEXT,
        first_entry INTEGER,
        last_entry INTEGER,
        asked_by TEXT NOT NULL REFERENCES person,
        created_at INTEGER NOT NULL,
        closed_at INTEGER,
        UNIQUE (conversation_id, number)
      ) STRICT;
      CREATE INDEX exchange_open ON exchange (closed_at) WHERE closed_at IS NULL;
      -- One attempt at an exchange. The id is also the engine's request id, so handing it over twice is harmless.
      CREATE TABLE run (
        id TEXT PRIMARY KEY,
        exchange_id TEXT NOT NULL REFERENCES exchange,
        again INTEGER NOT NULL,
        state TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER
      ) STRICT;
      CREATE INDEX run_exchange ON run (exchange_id);
      CREATE TABLE approval (
        action TEXT NOT NULL,
        key TEXT NOT NULL,
        exchange_id TEXT NOT NULL REFERENCES exchange,
        what TEXT NOT NULL,
        allowed INTEGER NOT NULL,
        for_conversation INTEGER NOT NULL,
        person_id TEXT NOT NULL REFERENCES person,
        at INTEGER NOT NULL,
        PRIMARY KEY (action, key)
      ) STRICT;
    `),
  (tx) =>
    tx.exec(`
      ALTER TABLE conversation ADD COLUMN from_exchange TEXT REFERENCES exchange;
      ALTER TABLE conversation ADD COLUMN from_quote TEXT;
      ALTER TABLE conversation ADD COLUMN removed_at INTEGER;
      UPDATE conversation SET name = coalesce(
        (SELECT substr(question, 1, 60) FROM exchange WHERE conversation_id = conversation.id AND number = 1), '')
        WHERE name = 'Conversation';
      CREATE TABLE unread (
        person_id TEXT NOT NULL REFERENCES person,
        conversation_id TEXT NOT NULL REFERENCES conversation,
        PRIMARY KEY (person_id, conversation_id)
      ) STRICT;
      -- How the map looks to one person. Agents never see it.
      CREATE TABLE layout (
        person_id TEXT NOT NULL REFERENCES person,
        layout TEXT NOT NULL,
        node_id TEXT NOT NULL,
        x REAL, y REAL, w REAL, h REAL,
        open INTEGER,
        PRIMARY KEY (person_id, layout, node_id)
      ) STRICT;
    `),
  (tx) =>
    tx.exec(`
      CREATE TABLE item (
        id TEXT PRIMARY KEY,
        map_id TEXT NOT NULL REFERENCES map,
        kind TEXT NOT NULL,
        created_by TEXT NOT NULL REFERENCES person,
        created_at INTEGER NOT NULL,
        removed_at INTEGER
      ) STRICT;
      -- Never changes once a question was sent with it.
      CREATE TABLE item_version (
        item_id TEXT NOT NULL REFERENCES item,
        number INTEGER NOT NULL,
        title TEXT NOT NULL,
        text TEXT NOT NULL,
        file TEXT,
        small TEXT,
        gives TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (item_id, number)
      ) STRICT;
      -- Goes with the next question of the conversation.
      CREATE TABLE connection (
        item_id TEXT NOT NULL REFERENCES item,
        conversation_id TEXT NOT NULL REFERENCES conversation,
        person_id TEXT NOT NULL REFERENCES person,
        PRIMARY KEY (item_id, conversation_id)
      ) STRICT;
      -- What a question was sent with, in the exact words.
      CREATE TABLE used (
        exchange_id TEXT NOT NULL REFERENCES exchange,
        position INTEGER NOT NULL,
        item_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        sent TEXT NOT NULL,
        image TEXT,
        PRIMARY KEY (exchange_id, position),
        FOREIGN KEY (item_id, version) REFERENCES item_version (item_id, number)
      ) STRICT;
    `),
  // Agents do not see private ones when they look over the canvas.
  (tx) =>
    tx.exec(`
      ALTER TABLE conversation ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE item ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
    `),
  // A collapsed box has a size of its own.
  (tx) => tx.exec("ALTER TABLE layout ADD COLUMN low_w REAL; ALTER TABLE layout ADD COLUMN low_h REAL;"),
  (tx) =>
    tx.exec(`
      -- Which file shows what a box holds. Without a hash it was not written yet.
      CREATE TABLE box_file (
        item_id TEXT PRIMARY KEY REFERENCES item,
        path TEXT NOT NULL,
        hash TEXT, size INTEGER, mtime REAL,
        mine INTEGER NOT NULL,
        own_name INTEGER NOT NULL
      ) STRICT;
    `),
  // Every conversation is told about pinned boxes. A question remembers what it said about them.
  (tx) =>
    tx.exec(`
      ALTER TABLE conversation ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE item ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE exchange ADD COLUMN told TEXT;
      ALTER TABLE box_file ADD COLUMN ino INTEGER;
    `),
  // Boxes that agents made.
  (tx) =>
    tx.exec(`
      ALTER TABLE item ADD COLUMN made_by TEXT REFERENCES exchange;
      ALTER TABLE item ADD COLUMN suggested INTEGER NOT NULL DEFAULT 0;
    `),
  // What an agent has read of notes, so that it hears what changed and never writes over words it has not seen.
  (tx) => tx.exec("ALTER TABLE exchange ADD COLUMN seen TEXT"),
  // Several canvases in one project, as tabs. The one that was there is the first.
  (tx) =>
    tx.exec(`
      ALTER TABLE map ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE map ADD COLUMN removed_at INTEGER;
      UPDATE map SET name = 'Main';
    `),
  // Titled areas. Their places are in the layout.
  (tx) =>
    tx.exec(`
      CREATE TABLE frame (
        id TEXT PRIMARY KEY,
        map_id TEXT NOT NULL REFERENCES map,
        title TEXT NOT NULL,
        created_by TEXT NOT NULL REFERENCES person,
        removed_at INTEGER
      ) STRICT;
    `),
  // What a collapsed conversation says.
  (tx) => tx.exec("ALTER TABLE conversation ADD COLUMN summary TEXT"),
  // Boxes whose file went to the Trash.
  (tx) => tx.exec("ALTER TABLE item ADD COLUMN trashed INTEGER NOT NULL DEFAULT 0"),
  // Boxes that a question gave only the name of.
  (tx) => tx.exec("ALTER TABLE used ADD COLUMN named INTEGER NOT NULL DEFAULT 0"),
  // Drawn and written over boxes and on the canvas.
  (tx) =>
    tx.exec(`
      CREATE TABLE mark (
        id TEXT PRIMARY KEY,
        map_id TEXT NOT NULL REFERENCES map,
        on_id TEXT,
        look TEXT NOT NULL,
        created_by TEXT NOT NULL REFERENCES person,
        removed_at INTEGER
      ) STRICT;
    `),
  // The skill that a question was started with, in the exact words that went along.
  (tx) => tx.exec("ALTER TABLE exchange ADD COLUMN skill TEXT"),
  // Which box lies over another, and which the user locked in its place.
  (tx) => tx.exec("ALTER TABLE layout ADD COLUMN z INTEGER; ALTER TABLE layout ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;"),
  // What a plugin found behind a link, for the page.
  (tx) => tx.exec("ALTER TABLE item_version ADD COLUMN card TEXT"),
  // Where a plugin can get the sound behind a link.
  (tx) => tx.exec("ALTER TABLE item_version ADD COLUMN sound TEXT"),
  // Conversations that were taken out of the bin for good.
  (tx) => tx.exec("ALTER TABLE conversation ADD COLUMN trashed INTEGER NOT NULL DEFAULT 0"),
  // The folder of a tab's files, and what stays the same about it when somebody moves it.
  (tx) => tx.exec("ALTER TABLE map ADD COLUMN folder TEXT; ALTER TABLE map ADD COLUMN folder_ino INTEGER;"),
  // Conversations as files, and what answered each question.
  (tx) =>
    tx.exec(`
      ALTER TABLE exchange ADD COLUMN model TEXT;
      -- moved: the user put it somewhere else. aside: where the latest one is that was changed in another program.
      CREATE TABLE conversation_file (
        conversation_id TEXT PRIMARY KEY REFERENCES conversation,
        path TEXT NOT NULL,
        hash TEXT, size INTEGER, mtime REAL, ino INTEGER,
        moved INTEGER NOT NULL,
        aside TEXT
      ) STRICT;
    `),
  // What plugins make of each tab, kept up to date. The id says of which tab, by which plugin and in which format.
  (tx) =>
    tx.exec(`
      CREATE TABLE export_file (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL,
        hash TEXT, size INTEGER, mtime REAL, ino INTEGER,
        moved INTEGER NOT NULL,
        aside TEXT
      ) STRICT;
    `),
  // Higher than its words.
  (tx) => tx.exec("ALTER TABLE layout ADD COLUMN roomy INTEGER NOT NULL DEFAULT 0"),
  // The colour that the user gave a note or a frame.
  (tx) => tx.exec("ALTER TABLE item ADD COLUMN colour TEXT; ALTER TABLE frame ADD COLUMN colour TEXT;"),
  // The ids of the boxes in a column, in their order, as JSON. A frame has none.
  (tx) => tx.exec("ALTER TABLE frame ADD COLUMN boxes TEXT"),
  // Lines that say how boxes and frames relate.
  (tx) =>
    tx.exec(`
      CREATE TABLE relation (
        id TEXT PRIMARY KEY,
        map_id TEXT NOT NULL REFERENCES map,
        from_id TEXT NOT NULL,
        to_id TEXT NOT NULL,
        label TEXT NOT NULL,
        plain INTEGER NOT NULL,
        made_by TEXT,
        created_by TEXT NOT NULL REFERENCES person,
        removed_at INTEGER
      ) STRICT;
    `),
];
/** Where kept files are remembered, and by what. */
const KEPT = { conversation_file: "conversation_id", export_file: "id" } as const;
export type KeptIn = keyof typeof KEPT;

/** As stored in allow_changes, which began as a yes or no. */
const MODES: readonly Mode[] = ["ask", "edits", "auto"];

/** How much of a box went along, as stored in `named`, which began as a yes or no. */
const HOW: readonly Pick<Given, "named" | "listed" | "card" | "whole">[] = [{}, { named: true }, { whole: true }, { card: true }, { named: true, listed: true }];
const howOf = ({ listed, named, whole, card }: Given) => (listed ? 4 : named ? 1 : card ? 3 : whole ? 2 : 0);

/** The only layout so far. Others keep their own places. */
const LAYOUT = "fragments";

export type ConversationRow = {
  id: string;
  tab: string;
  name: string;
  engineId: number;
  from?: { exchange: string; quote?: string };
  model?: ModelRef;
  instructionsHash: string;
  mode: Mode;
  unread: boolean;
  removed: boolean;
  /** Not in the bin any more either. */
  trashed?: boolean;
  private: boolean;
  pinned: boolean;
  summary?: { title?: string; text: string; upTo: string; words?: string };
};

export type ExchangeRow = {
  id: string;
  conversationId: string;
  number: number;
  question: string;
  state: ExchangeState;
  parts: Part[];
  /** Only while it runs, and never stored. */
  wait?: string;
  error?: string;
  tokens?: Tokens;
  model?: ModelRef;
  firstEntry?: number;
  lastEntry?: number;
  createdAt: number;
  closed: boolean;
  used: Given[];
  skill?: UsedSkill & { sent: string };
  told?: Told[];
  seen?: SeenItem[];
};

/** An item and a conversation that it is connected to. */
export type Tie = readonly [item: string, conversation: string];

export type RunRow = { id: string; exchangeId: string; again: boolean };

/** One project's own tables. The engine keeps its tables in the same file. */
export class ProjectDb {
  private constructor(readonly db: SqliteDatabase) {}

  /** Opens the database, after a backup when this version of the app or the engine would change its format. */
  static async open(dir: string, engineVersion: string): Promise<ProjectDb> {
    privateDir(dir);
    const file = join(dir, "project.db");
    const isNew = !existsSync(file);
    const db = openSqlite(file);
    try {
      if (!isNew) {
        await db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT");
        const version = await schemaVersion(db);
        const engine = await db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'engine'");
        if (version && (version < UPGRADES.length || engine?.value !== engineVersion)) await backUp(db, dir);
      }
      await upgrade(db, UPGRADES);
      await db.run("INSERT OR REPLACE INTO meta VALUES ('engine', ?)", engineVersion);
      return new ProjectDb(db);
    } catch (error) {
      await db.close();
      throw error;
    }
  }

  async note(key: string): Promise<string | undefined> {
    return (await this.db.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", key))?.value;
  }
  setNote(key: string, value: string | undefined) {
    return value === undefined ? this.db.run("DELETE FROM meta WHERE key = ?", key) : this.db.run("INSERT OR REPLACE INTO meta VALUES (?, ?)", key, value);
  }

  /** Where each tab keeps its files, also removed ones. The oldest is the first, whatever the order on the page. */
  async tabFolders(): Promise<TabFolder[]> {
    const rows = await this.db.all<{ id: string; name: string; folder: string | null; folder_ino: number | null }>("SELECT id, name, folder, folder_ino FROM map ORDER BY rowid");
    return rows.map((row, index) => ({ tab: row.id, name: row.name, first: index === 0, path: row.folder ?? undefined, ino: row.folder_ino ?? undefined }));
  }
  /** Keeps a tab's folder, and the new paths of the files that moved with it. Both or neither. */
  setTabFolder({ tab, path, ino }: Pick<TabFolder, "tab" | "path" | "ino">, moved: readonly BoxFile[] = [], kept: Partial<Record<KeptIn, readonly KeptFile[]>> = {}) {
    return this.db.transaction(async (tx) => {
      for (const [table, files] of Object.entries(kept) as [KeptIn, readonly KeptFile[]][]) for (const one of files) await tx.run(`UPDATE ${table} SET path = ?, aside = ? WHERE ${KEPT[table]} = ?`, one.path, one.aside ?? null, one.id);
      await tx.run("UPDATE map SET folder = ?, folder_ino = ? WHERE id = ?", path ?? null, ino ?? null, tab);
      for (const row of moved) await tx.run("UPDATE box_file SET path = ? WHERE item_id = ?", row.path, row.itemId);
    });
  }

  async boxFiles(): Promise<BoxFile[]> {
    const rows = await this.db.all<{ item_id: string; path: string; hash: string | null; size: number; mtime: number; mine: number; own_name: number; ino: number | null }>("SELECT * FROM box_file");
    return rows.map((row) => ({
      itemId: row.item_id, path: row.path, stamp: row.hash === null ? undefined : { hash: row.hash, size: row.size, mtime: row.mtime, ino: row.ino ?? undefined }, mine: row.mine === 1, ownName: row.own_name === 1,
    }));
  }
  setBoxFile({ itemId, path, stamp, mine, ownName }: BoxFile) {
    return this.db.run("INSERT OR REPLACE INTO box_file (item_id, path, hash, size, mtime, mine, own_name, ino) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", itemId, path, stamp?.hash ?? null, stamp?.size ?? null, stamp?.mtime ?? null, mine ? 1 : 0, ownName ? 1 : 0, stamp?.ino ?? null);
  }
  async keptFiles(table: KeptIn): Promise<KeptFile[]> {
    const rows = await this.db.all<{ id: string; path: string; hash: string | null; size: number; mtime: number; ino: number | null; moved: number; aside: string | null }>(`SELECT *, ${KEPT[table]} AS id FROM ${table}`);
    return rows.map((row) => ({ id: row.id, path: row.path, stamp: row.hash === null ? undefined : { hash: row.hash, size: row.size, mtime: row.mtime, ino: row.ino ?? undefined }, moved: row.moved === 1, aside: row.aside ?? undefined }));
  }
  setKeptFile(table: KeptIn, { id, path, stamp, moved, aside }: KeptFile) {
    return this.db.run(`INSERT OR REPLACE INTO ${table} (${KEPT[table]}, path, hash, size, mtime, ino, moved, aside) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, id, path, stamp?.hash ?? null, stamp?.size ?? null, stamp?.mtime ?? null, stamp?.ino ?? null, moved ? 1 : 0, aside ?? null);
  }
  dropKeptFile(table: KeptIn, id: string) {
    return this.db.run(`DELETE FROM ${table} WHERE ${KEPT[table]} = ?`, id);
  }
  /** Takes back a box that was just added and whose file could not be written. */
  dropItem(id: string) {
    return this.db.transaction(async (tx) => {
      for (const [table, column] of [["box_file", "item_id"], ["connection", "item_id"], ["item_version", "item_id"], ["item", "id"]]) await tx.run(`DELETE FROM ${table} WHERE ${column} = ?`, id);
    });
  }

  /** The engine's id of the conversation that is changing files. */
  async turn(): Promise<number | undefined> {
    const row = await this.db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'turn'");
    return row && Number(row.value);
  }
  setTurn(id: number | undefined) {
    return id === undefined ? this.db.run("DELETE FROM meta WHERE key = 'turn'") : this.db.run("INSERT OR REPLACE INTO meta VALUES ('turn', ?)", String(id));
  }

  /** The person at this computer. There is only one for now, but everything records them. */
  async person(): Promise<string> {
    const known = await this.db.get<{ id: string }>("SELECT id FROM person LIMIT 1");
    if (known) return known.id;
    const id = crypto.randomUUID();
    await this.db.run("INSERT INTO person VALUES (?, 'Me')", id);
    return id;
  }

  /** The canvases of the project. There is always one. */
  async tabs(person: string): Promise<Tab[]> {
    const read = () => this.db.all<{ id: string; name: string; removed_at: number | null }>("SELECT id, name, removed_at FROM map ORDER BY position, rowid");
    let rows = await read();
    if (!rows.length) {
      await this.addTab({ id: crypto.randomUUID(), name: "Main", removed: false }, 0, person);
      rows = await read();
    }
    return rows.map((row) => ({ id: row.id, name: row.name, removed: row.removed_at !== null }));
  }
  addTab(tab: Tab, position: number, person: string) {
    return this.db.run("INSERT INTO map (id, name, created_by, position) VALUES (?, ?, ?, ?)", tab.id, tab.name, person, position);
  }
  /** Keeps names, order and what is removed. */
  setTabs(tabs: readonly Tab[]) {
    return this.db.transaction(async (tx) => {
      for (const [position, tab] of tabs.entries()) await tx.run("UPDATE map SET name = ?, position = ?, removed_at = CASE WHEN ? THEN coalesce(removed_at, ?) END WHERE id = ?", tab.name, position, tab.removed ? 1 : 0, Date.now(), tab.id);
    });
  }

  /** Those that were removed over a week ago are forgotten: undo is long gone by then. */
  async marks(): Promise<Mark[]> {
    await this.db.run("DELETE FROM mark WHERE removed_at < ?", Date.now() - 7 * 24 * 3600 * 1000);
    const rows = await this.db.all<{ id: string; map_id: string; on_id: string | null; look: string; removed_at: number | null }>("SELECT id, map_id, on_id, look, removed_at FROM mark ORDER BY rowid");
    return rows.map((row) => ({ id: row.id, tab: row.map_id, ...(row.on_id ? { on: row.on_id } : {}), look: JSON.parse(row.look), removed: row.removed_at !== null }));
  }
  async setMarks(marks: Mark[], person: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const { id, tab, on, look, removed } of marks)
        await tx.run(
          "INSERT INTO mark (id, map_id, on_id, look, created_by, removed_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET look = excluded.look, removed_at = excluded.removed_at",
          id, tab, on ?? null, JSON.stringify(look), person, removed ? Date.now() : null,
        );
    });
  }

  async frames(): Promise<Frame[]> {
    const rows = await this.db.all<{ id: string; map_id: string; title: string; colour: Tint | null; removed_at: number | null; boxes: string | null }>("SELECT id, map_id, title, colour, removed_at, boxes FROM frame ORDER BY rowid");
    return rows.map((row) => ({ id: row.id, tab: row.map_id, title: row.title, removed: row.removed_at !== null, colour: row.colour ?? undefined, ...(row.boxes !== null && { boxes: JSON.parse(row.boxes) as string[] }) }));
  }
  setFrame({ id, tab, title, removed, colour, boxes }: Frame, person: string) {
    return this.db.run(
      "INSERT INTO frame (id, map_id, title, created_by, removed_at, colour, boxes) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET title = excluded.title, removed_at = excluded.removed_at, colour = excluded.colour, boxes = excluded.boxes",
      id, tab, title, person, removed ? Date.now() : null, colour ?? null, boxes ? JSON.stringify(boxes) : null,
    );
  }

  async relations(): Promise<Relation[]> {
    const rows = await this.db.all<{ id: string; map_id: string; from_id: string; to_id: string; label: string; plain: number; made_by: string | null; removed_at: number | null }>("SELECT id, map_id, from_id, to_id, label, plain, made_by, removed_at FROM relation ORDER BY rowid");
    return rows.map((row) => ({ id: row.id, tab: row.map_id, from: row.from_id, to: row.to_id, label: row.label, plain: row.plain === 1, removed: row.removed_at !== null, madeBy: row.made_by ?? undefined }));
  }
  setRelations(relations: readonly Relation[], person: string) {
    return this.db.transaction(async (tx) => {
      for (const { id, tab, from, to, label, plain, removed, madeBy } of relations)
        await tx.run(
          "INSERT INTO relation (id, map_id, from_id, to_id, label, plain, made_by, created_by, removed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET from_id = excluded.from_id, to_id = excluded.to_id, label = excluded.label, plain = excluded.plain, made_by = excluded.made_by, removed_at = excluded.removed_at",
          id, tab, from, to, label, plain ? 1 : 0, madeBy ?? null, person, removed ? Date.now() : null,
        );
    });
  }

  async conversations(person: string): Promise<ConversationRow[]> {
    const rows = await this.db.all<Record<string, string | number | null>>(
      `SELECT *, EXISTS (SELECT 1 FROM unread WHERE conversation_id = conversation.id AND person_id = ?) AS unread
       FROM conversation ORDER BY created_at, rowid`,
      person,
    );
    return rows.map((row) => ({
      id: row.id as string,
      tab: row.map_id as string,
      name: row.name as string,
      engineId: row.engine_id as number,
      from: row.from_exchange ? { exchange: row.from_exchange as string, quote: (row.from_quote as string) ?? undefined } : undefined,
      model: row.model ? JSON.parse(row.model as string) : undefined,
      instructionsHash: row.instructions_hash as string,
      mode: MODES[row.allow_changes as number] ?? "ask",
      unread: row.unread === 1,
      removed: row.removed_at !== null,
      trashed: row.trashed === 1 || undefined,
      private: row.private === 1,
      pinned: row.pinned === 1,
      summary: row.summary ? JSON.parse(row.summary as string) : undefined,
    }));
  }

  async addConversation(row: ConversationRow, workingCopy: string, person: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO conversation (id, map_id, name, engine_id, working_copy, model, instructions_hash, created_by, created_at, private, head_id, from_exchange, from_quote)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        row.id,
        row.tab,
        row.name,
        row.engineId,
        workingCopy,
        row.model ? JSON.stringify(row.model) : null,
        row.instructionsHash,
        person,
        Date.now(),
        row.private ? 1 : 0,
        row.from?.exchange ?? null,
        row.from?.exchange ?? null,
        row.from?.quote ?? null,
      );
    });
  }

  setModel(id: string, model: ModelRef) {
    return this.db.run("UPDATE conversation SET model = ? WHERE id = ?", JSON.stringify(model), id);
  }
  setSummary(id: string, summary: { title?: string; text: string; upTo: string; words?: string }) {
    return this.db.run("UPDATE conversation SET summary = ? WHERE id = ?", JSON.stringify(summary), id);
  }
  setName(id: string, name: string) {
    return this.db.run("UPDATE conversation SET name = ? WHERE id = ?", name, id);
  }
  setSeen(id: string, person: string) {
    return this.db.run("DELETE FROM unread WHERE conversation_id = ? AND person_id = ?", id, person);
  }
  async setRemoved(ids: string[], removed: boolean): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const id of ids) await tx.run("UPDATE conversation SET removed_at = ?, trashed = 0 WHERE id = ?", removed ? Date.now() : null, id);
    });
  }
  async setTrashed(ids: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const id of ids) await tx.run("UPDATE conversation SET trashed = 1 WHERE id = ?", id);
    });
  }

  async layout(person: string): Promise<NodeLayout[]> {
    const rows = await this.db.all<Record<string, string | number | null>>(
      "SELECT node_id AS id, x, y, w, h, open, low_w, low_h, z, roomy, locked FROM layout WHERE person_id = ? AND layout = ?",
      person,
      LAYOUT,
    );
    const number = (value: unknown) => (value as number | null) ?? undefined;
    return rows.map((row) => ({
      id: row.id as string, x: number(row.x), y: number(row.y), w: number(row.w), h: number(row.h), lowW: number(row.low_w), lowH: number(row.low_h),
      open: row.open === null ? undefined : row.open === 1, z: number(row.z), roomy: row.roomy === 1 || undefined, locked: row.locked === 1 || undefined,
    }));
  }

  async setLayout(nodes: NodeLayout[], person: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const { id, x, y, w, h, open, lowW, lowH, z, roomy, locked } of nodes)
        await tx.run(
          "INSERT OR REPLACE INTO layout (person_id, layout, node_id, x, y, w, h, open, low_w, low_h, z, roomy, locked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          person, LAYOUT, id, x ?? null, y ?? null, w ?? null, h ?? null, open === undefined ? null : open ? 1 : 0, lowW ?? null, lowH ?? null, z ?? null, roomy ? 1 : 0, locked ? 1 : 0,
        );
    });
  }

  async items(): Promise<Item[]> {
    const attached = await this.db.all<{ item_id: string; conversation_id: string }>("SELECT item_id, conversation_id FROM connection ORDER BY rowid");
    const rows = await this.db.all<Record<string, string | number | null>>(
      `SELECT item.id, item.map_id, item.kind, item.removed_at, item.private, item.pinned, item.made_by, item.suggested, item.trashed, item.colour, version.* FROM item JOIN item_version AS version ON version.item_id = item.id
       WHERE number = (SELECT max(number) FROM item_version WHERE item_id = item.id) ORDER BY item.created_at, item.rowid`,
    );
    const file = (value: unknown): FileRef | undefined => (value ? JSON.parse(value as string) : undefined);
    return rows.map((row) => ({
      id: row.id as string, tab: row.map_id as string, kind: row.kind as ItemKind, title: row.title as string, text: row.text as string, file: file(row.file), small: file(row.small), ...(row.card ? { card: JSON.parse(row.card as string) as LinkCard } : {}), ...(row.sound ? { sound: JSON.parse(row.sound as string) as Item["sound"] } : {}),
      version: row.number as number, gives: row.gives as Item["gives"], removed: row.removed_at !== null, private: row.private === 1, pinned: row.pinned === 1,
      madeBy: (row.made_by as string) ?? undefined, suggested: row.suggested === 1, trashed: row.trashed === 1 || undefined, colour: (row.colour as Tint) ?? undefined,
      attached: attached.filter((one) => one.item_id === row.id).map((one) => one.conversation_id),
    }));
  }

  async addItem(item: Item, person: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run("INSERT INTO item (id, map_id, kind, created_by, created_at, pinned, private, made_by, suggested) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", item.id, item.tab, item.kind, person, Date.now(), item.pinned ? 1 : 0, item.private ? 1 : 0, item.madeBy ?? null, item.suggested ? 1 : 0);
      await putVersion(tx, item);
      for (const id of item.attached) await tx.run("INSERT INTO connection VALUES (?, ?, ?)", item.id, id, person);
    });
  }
  setColour(id: string, colour: Tint | undefined) {
    return this.db.run("UPDATE item SET colour = ? WHERE id = ?", colour ?? null, id);
  }
  /** Replaces the version with this number, or adds it. The caller knows whether the old one may still change. */
  async setItem(item: Item): Promise<void> {
    await this.db.transaction((tx) => putVersion(tx, item));
  }
  setItemTrashed(id: string, trashed: boolean) {
    return this.db.run("UPDATE item SET trashed = ? WHERE id = ?", trashed ? 1 : 0, id);
  }
  setItemRemoved(id: string, removed: boolean) {
    return this.db.run("UPDATE item SET removed_at = ? WHERE id = ?", removed ? Date.now() : null, id);
  }
  /** Puts items, frames and lines on another canvas, with what is drawn on the items. `cut`, `tie`: connections of an item to a conversation. */
  moveTo(tab: string, items: readonly string[], frames: readonly string[], lines: readonly string[], cut: readonly Tie[], tie: readonly Tie[], person: string) {
    return this.db.transaction(async (tx) => {
      for (const id of items) {
        await tx.run("UPDATE item SET map_id = ? WHERE id = ?", tab, id);
        await tx.run("UPDATE mark SET map_id = ? WHERE on_id = ?", tab, id);
      }
      for (const id of frames) await tx.run("UPDATE frame SET map_id = ? WHERE id = ?", tab, id);
      for (const id of lines) await tx.run("UPDATE relation SET map_id = ? WHERE id = ?", tab, id);
      for (const [item, conversation] of cut) await tx.run("DELETE FROM connection WHERE item_id = ? AND conversation_id = ?", item, conversation);
      for (const [item, conversation] of tie) await tx.run("INSERT OR IGNORE INTO connection VALUES (?, ?, ?)", item, conversation, person);
    });
  }
  /** Hiding something also takes its pin off. */
  setShown(id: string, seen: { private: boolean; pinned: boolean }) {
    // Both kinds have ids of their own, so only one of these finds anything.
    return this.db.transaction(async (tx) => {
      await tx.run("UPDATE item SET suggested = 0 WHERE id = ?", id);
      for (const table of ["conversation", "item"]) await tx.run(`UPDATE ${table} SET private = ?, pinned = ? WHERE id = ?`, seen.private ? 1 : 0, seen.pinned ? 1 : 0, id);
    });
  }
  setAttached(item: string, conversation: string, attached: boolean, person: string) {
    return attached
      ? this.db.run("INSERT OR IGNORE INTO connection VALUES (?, ?, ?)", item, conversation, person)
      : this.db.run("DELETE FROM connection WHERE item_id = ? AND conversation_id = ?", item, conversation);
  }

  setMode(id: string, mode: Mode) {
    return this.db.run("UPDATE conversation SET allow_changes = ? WHERE id = ?", MODES.indexOf(mode), id);
  }
  setInstructions(id: string, hash: string) {
    return this.db.run("UPDATE conversation SET instructions_hash = ? WHERE id = ?", hash, id);
  }

  async exchanges(conversationId: string): Promise<ExchangeRow[]> {
    const rows = await this.db.all<Record<string, string | number | null>>(
      "SELECT * FROM exchange WHERE conversation_id = ? ORDER BY number",
      conversationId,
    );
    const used = await this.db.all<Record<string, string | number | null>>(
      "SELECT used.* FROM used JOIN exchange ON exchange.id = exchange_id WHERE conversation_id = ? ORDER BY position",
      conversationId,
    );
    return rows.map((row) => ({
      used: used.filter((one) => one.exchange_id === row.id).map((one) => ({
        id: one.item_id as string, kind: one.kind as ItemKind, title: one.title as string, version: one.version as number, sent: one.sent as string, ...HOW[one.named as number],
        image: one.image ? JSON.parse(one.image as string) : undefined,
      })),
      id: row.id as string,
      conversationId,
      number: row.number as number,
      question: row.question as string,
      state: row.state as ExchangeState,
      parts: JSON.parse(row.parts as string),
      skill: row.skill ? JSON.parse(row.skill as string) : undefined,
      told: row.told ? JSON.parse(row.told as string) : undefined,
      seen: row.seen ? JSON.parse(row.seen as string) : undefined,
      error: (row.error as string) ?? undefined,
      tokens: row.tokens ? JSON.parse(row.tokens as string) : undefined,
      model: row.model ? JSON.parse(row.model as string) : undefined,
      firstEntry: (row.first_entry as number) ?? undefined,
      lastEntry: (row.last_entry as number) ?? undefined,
      createdAt: row.created_at as number,
      closed: row.closed_at !== null,
    }));
  }

  /** Stores a question and its first run. The conversation then ends at it. */
  /** What was attached has now been given. Those that last (`src/path.ts`) stay connected when they are in `connected`. */
  async addExchange(row: ExchangeRow, runId: string, person: string, connected: ReadonlySet<string>, lasting: (id: string) => boolean): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO exchange (id, conversation_id, parent_id, number, question, state, asked_by, created_at, told, seen, skill)
         SELECT ?, id, head_id, ?, ?, ?, ?, ?, ?, ?, ? FROM conversation WHERE id = ?`,
        row.id,
        row.number,
        row.question,
        row.state,
        person,
        row.createdAt,
        row.told?.length ? JSON.stringify(row.told) : null,
        row.seen?.length ? JSON.stringify(row.seen) : null,
        row.skill ? JSON.stringify(row.skill) : null,
        row.conversationId,
      );
      await tx.run("UPDATE conversation SET head_id = ? WHERE id = ?", row.id, row.conversationId);
      for (const [position, item] of row.used.entries()) {
        await tx.run(
          "INSERT INTO used (exchange_id, position, item_id, version, kind, title, sent, image, named) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          row.id, position, item.id, item.version, item.kind, item.title, item.sent, item.image ? JSON.stringify(item.image) : null, howOf(item),
        );
        if (lasting(item.id) && !connected.has(item.id)) continue;
        if (lasting(item.id)) await tx.run("INSERT OR IGNORE INTO connection VALUES (?, ?, ?)", item.id, row.conversationId, person);
        else await tx.run("DELETE FROM connection WHERE item_id = ? AND conversation_id = ?", item.id, row.conversationId);
      }
      await tx.run("INSERT INTO run VALUES (?, ?, 0, 'running', ?, NULL)", runId, row.id, Date.now());
    });
  }

  setExchangeSeen(id: string, seen: SeenItem[]) {
    return this.db.run("UPDATE exchange SET seen = ? WHERE id = ?", JSON.stringify(seen), id);
  }
  /** The words of an earlier version. */
  async textOf(item: string, version: number): Promise<string | undefined> {
    return (await this.db.all<{ text: string }>("SELECT text FROM item_version WHERE item_id = ? AND number = ?", item, version))[0]?.text;
  }

  /** Starts another attempt at an exchange that failed. */
  async addRun(runId: string, exchangeId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run("INSERT INTO run VALUES (?, ?, 1, 'running', ?, NULL)", runId, exchangeId, Date.now());
      await tx.run("UPDATE exchange SET state = 'running', error = NULL WHERE id = ? AND closed_at IS NULL", exchangeId);
    });
  }

  /**
   * Takes a conversation back to before one of its questions. That question and what follows go to `old`, which gets the
   * place in time of the first one, so that a conversation still comes before everything that branched from it.
   */
  async rewind(row: ConversationRow, old: ConversationRow, number: number, workingCopy: string, person: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO conversation (id, map_id, name, engine_id, working_copy, model, instructions_hash, created_by, created_at, head_id, from_exchange, from_quote, removed_at, private)
         SELECT ?, map_id, ?, ?, ?, model, ?, ?, created_at, head_id, ?, ?, ?, private FROM conversation WHERE id = ?`,
        old.id, old.name, old.engineId, workingCopy, old.instructionsHash, person, old.from?.exchange ?? null, old.from?.quote ?? null, old.removed ? Date.now() : null, row.id,
      );
      await tx.run("UPDATE exchange SET conversation_id = ?, closed_at = coalesce(closed_at, ?) WHERE conversation_id = ? AND number >= ?", old.id, Date.now(), row.id, number);
      await tx.run(
        `UPDATE conversation SET engine_id = ?, instructions_hash = ?, name = ?,
         head_id = coalesce((SELECT id FROM exchange WHERE conversation_id = conversation.id ORDER BY number DESC LIMIT 1), from_exchange) WHERE id = ?`,
        row.engineId, row.instructionsHash, row.name, row.id,
      );
    });
  }

  /** Runs that had not ended when we last stopped, oldest question first. */
  async openRuns(): Promise<RunRow[]> {
    const rows = await this.db.all<{ id: string; exchangeId: string; again: number }>(
      `SELECT run.id, run.exchange_id AS exchangeId, run.again FROM run JOIN exchange ON exchange.id = run.exchange_id
       WHERE run.ended_at IS NULL ORDER BY exchange.created_at, exchange.number`,
    );
    return rows.map((row) => ({ ...row, again: row.again === 1 }));
  }

  /** Ends a run and stores its result. A failed exchange stays open, so it can be tried again. */
  async endRun(runId: string, row: ExchangeRow, person: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const now = Date.now();
      await tx.run("UPDATE run SET state = ?, ended_at = ? WHERE id = ?", row.state, now, runId);
      await tx.run(
        `UPDATE exchange SET state = ?, parts = ?, error = ?, tokens = ?, model = ?, first_entry = ?, last_entry = ?, closed_at = ?
         WHERE id = ? AND closed_at IS NULL`,
        row.state,
        JSON.stringify(row.parts),
        row.error ?? null,
        row.tokens ? JSON.stringify(row.tokens) : null,
        row.model ? JSON.stringify(row.model) : null,
        row.firstEntry ?? null,
        row.lastEntry ?? null,
        row.closed ? now : null,
        row.id,
      );
      await tx.run("INSERT OR IGNORE INTO unread VALUES (?, ?)", person, row.conversationId);
    });
  }

  closeExchange(id: string) {
    return this.db.run("UPDATE exchange SET closed_at = ? WHERE id = ? AND closed_at IS NULL", Date.now(), id);
  }

  dropApproval(action: string, key: string) {
    return this.db.run("DELETE FROM approval WHERE action = ? AND key = ?", action, key);
  }

  addApproval(a: { action: string; key: string; exchangeId: string; what: string; allowed: boolean; all: boolean; person: string }) {
    return this.db.run(
      "INSERT OR REPLACE INTO approval VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      a.action,
      a.key,
      a.exchangeId,
      a.what,
      a.allowed ? 1 : 0,
      a.all ? 1 : 0,
      a.person,
      Date.now(),
    );
  }
}

async function putVersion(tx: SqliteExecutor, item: Item): Promise<void> {
  const file = (value: FileRef | undefined) => (value ? JSON.stringify(value) : null);
  await tx.run(
    `INSERT INTO item_version (item_id, number, title, text, file, small, gives, created_at, card, sound) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO UPDATE SET title = excluded.title, text = excluded.text, file = excluded.file, small = excluded.small, gives = excluded.gives, created_at = excluded.created_at, card = excluded.card, sound = excluded.sound`,
    item.id, item.version, item.title, item.text, file(item.file), file(item.small), item.gives, Date.now(), item.card ? JSON.stringify(item.card) : null, item.sound ? JSON.stringify(item.sound) : null,
  );
}

/** A copy of the database before its format changes. The newest three are kept. */
async function backUp(db: SqliteDatabase, dir: string): Promise<void> {
  const folder = privateDir(join(dir, "backups"));
  const name = `project-${new Date().toISOString().replaceAll(":", "-")}.db`;
  await db.run("VACUUM INTO ?", join(folder, name));
  const old = readdirSync(folder).filter((file) => file.startsWith("project-")).sort().slice(0, -3);
  for (const file of old) rmSync(join(folder, file));
}
