import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openSqlite, type SqliteDatabase } from "../engine/sqlite.ts";
import type { ExchangeState, ModelRef, Part, Tokens } from "../shared.ts";
import { privateDir } from "./paths.ts";
import { schemaVersion, type Upgrade, upgrade } from "./upgrade.ts";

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
];

export type ConversationRow = {
  id: string;
  name: string;
  engineId: number;
  headId: string | null;
  model?: ModelRef;
  instructionsHash: string;
  allowChanges: boolean;
};

export type ExchangeRow = {
  id: string;
  conversationId: string;
  number: number;
  question: string;
  state: ExchangeState;
  parts: Part[];
  error?: string;
  tokens?: Tokens;
  firstEntry?: number;
  createdAt: number;
  closed: boolean;
};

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

  /** The person at this computer. There is only one for now, but everything records them. */
  async person(): Promise<string> {
    const known = await this.db.get<{ id: string }>("SELECT id FROM person LIMIT 1");
    if (known) return known.id;
    const id = crypto.randomUUID();
    await this.db.run("INSERT INTO person VALUES (?, 'Me')", id);
    return id;
  }

  async conversations(): Promise<ConversationRow[]> {
    const rows = await this.db.all<Record<string, string | number | null>>("SELECT * FROM conversation ORDER BY created_at");
    return rows.map((row) => ({
      id: row.id as string,
      name: row.name as string,
      engineId: row.engine_id as number,
      headId: row.head_id as string | null,
      model: row.model ? JSON.parse(row.model as string) : undefined,
      instructionsHash: row.instructions_hash as string,
      allowChanges: row.allow_changes === 1,
    }));
  }

  async addConversation(row: ConversationRow, workingCopy: string, person: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      let map = await tx.get<{ id: string }>("SELECT id FROM map LIMIT 1");
      if (!map) {
        map = { id: crypto.randomUUID() };
        await tx.run("INSERT INTO map VALUES (?, 'Map', ?)", map.id, person);
      }
      await tx.run(
        `INSERT INTO conversation (id, map_id, name, engine_id, working_copy, model, instructions_hash, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        row.id,
        map.id,
        row.name,
        row.engineId,
        workingCopy,
        row.model ? JSON.stringify(row.model) : null,
        row.instructionsHash,
        person,
        Date.now(),
      );
    });
  }

  setModel(id: string, model: ModelRef) {
    return this.db.run("UPDATE conversation SET model = ? WHERE id = ?", JSON.stringify(model), id);
  }
  setAllowChanges(id: string, allow: boolean) {
    return this.db.run("UPDATE conversation SET allow_changes = ? WHERE id = ?", allow ? 1 : 0, id);
  }
  setInstructions(id: string, hash: string) {
    return this.db.run("UPDATE conversation SET instructions_hash = ? WHERE id = ?", hash, id);
  }

  async exchanges(conversationId: string): Promise<ExchangeRow[]> {
    const rows = await this.db.all<Record<string, string | number | null>>(
      "SELECT * FROM exchange WHERE conversation_id = ? ORDER BY number",
      conversationId,
    );
    return rows.map((row) => ({
      id: row.id as string,
      conversationId,
      number: row.number as number,
      question: row.question as string,
      state: row.state as ExchangeState,
      parts: JSON.parse(row.parts as string),
      error: (row.error as string) ?? undefined,
      tokens: row.tokens ? JSON.parse(row.tokens as string) : undefined,
      firstEntry: (row.first_entry as number) ?? undefined,
      createdAt: row.created_at as number,
      closed: row.closed_at !== null,
    }));
  }

  /** Stores a question and its first run. The conversation then ends at it. */
  async addExchange(row: ExchangeRow, runId: string, person: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO exchange (id, conversation_id, parent_id, number, question, state, asked_by, created_at)
         SELECT ?, id, head_id, ?, ?, ?, ?, ? FROM conversation WHERE id = ?`,
        row.id,
        row.number,
        row.question,
        row.state,
        person,
        row.createdAt,
        row.conversationId,
      );
      await tx.run("UPDATE conversation SET head_id = ? WHERE id = ?", row.id, row.conversationId);
      await tx.run("INSERT INTO run VALUES (?, ?, 0, 'running', ?, NULL)", runId, row.id, Date.now());
    });
  }

  /** Starts another attempt at an exchange that failed. */
  async addRun(runId: string, exchangeId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run("INSERT INTO run VALUES (?, ?, 1, 'running', ?, NULL)", runId, exchangeId, Date.now());
      await tx.run("UPDATE exchange SET state = 'running', error = NULL WHERE id = ? AND closed_at IS NULL", exchangeId);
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
  async endRun(runId: string, row: ExchangeRow, lastEntry: number | undefined): Promise<void> {
    await this.db.transaction(async (tx) => {
      const now = Date.now();
      await tx.run("UPDATE run SET state = ?, ended_at = ? WHERE id = ?", row.state, now, runId);
      await tx.run(
        `UPDATE exchange SET state = ?, parts = ?, error = ?, tokens = ?, first_entry = ?, last_entry = ?, closed_at = ?
         WHERE id = ? AND closed_at IS NULL`,
        row.state,
        JSON.stringify(row.parts),
        row.error ?? null,
        row.tokens ? JSON.stringify(row.tokens) : null,
        row.firstEntry ?? null,
        lastEntry ?? null,
        row.closed ? now : null,
        row.id,
      );
    });
  }

  closeExchange(id: string) {
    return this.db.run("UPDATE exchange SET closed_at = ? WHERE id = ? AND closed_at IS NULL", Date.now(), id);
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

/** A copy of the database before its format changes. The newest three are kept. */
async function backUp(db: SqliteDatabase, dir: string): Promise<void> {
  const folder = privateDir(join(dir, "backups"));
  const name = `project-${new Date().toISOString().replaceAll(":", "-")}.db`;
  await db.run("VACUUM INTO ?", join(folder, name));
  const old = readdirSync(folder).filter((file) => file.startsWith("project-")).sort().slice(0, -3);
  for (const file of old) rmSync(join(folder, file));
}
