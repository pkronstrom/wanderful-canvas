import { Database, type SQLQueryBindings, type Statement } from "bun:sqlite";
import type { SqliteDatabase, SqliteExecutor, SqliteValue } from "@earendil-works/chord/sqlite";

export type { SqliteDatabase, SqliteExecutor };

/** Prepared statements kept per connection. */
const STATEMENT_LIMIT = 256;

/** Runs SQL on one connection. `gate` decides when an operation may start. */
class Executor implements SqliteExecutor {
  constructor(
    protected db: Database,
    protected statements: Map<string, Statement>,
    protected gate: <T>(operation: () => T) => Promise<T>,
  ) {}

  exec(sql: string) {
    return this.gate(() => void this.db.exec(sql));
  }
  run(sql: string, ...params: SqliteValue[]) {
    return this.gate(() => void this.prepared(sql).run(...(params as SQLQueryBindings[])));
  }
  runCounted(sql: string, ...params: SqliteValue[]) {
    return this.gate(() => Number(this.prepared(sql).run(...(params as SQLQueryBindings[])).changes));
  }
  get<T extends object>(sql: string, ...params: SqliteValue[]) {
    return this.gate(() => (this.prepared(sql).get(...(params as SQLQueryBindings[])) ?? undefined) as T | undefined);
  }
  all<T extends object>(sql: string, ...params: SqliteValue[]) {
    return this.gate(() => this.prepared(sql).all(...(params as SQLQueryBindings[])) as T[]);
  }

  private prepared(sql: string): Statement {
    const known = this.statements.get(sql);
    if (known) {
      this.statements.delete(sql); // most recently used goes last
      this.statements.set(sql, known);
      return known;
    }
    const statement = this.db.prepare(sql);
    this.statements.set(sql, statement);
    if (this.statements.size > STATEMENT_LIMIT) {
      const [oldest, old] = this.statements.entries().next().value!;
      this.statements.delete(oldest);
      old.finalize();
    }
    return statement;
  }
}

/** The engine's database interface on Bun's SQLite. Everything waits for a running transaction. */
export class BunSqlite extends Executor implements SqliteDatabase {
  private line: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(db: Database) {
    super(db, new Map(), (operation) => this.queue(async () => operation()));
  }

  private queue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.line.then(operation);
    this.line = result.catch(() => {});
    return result;
  }

  transaction<T>(callback: (tx: SqliteExecutor) => Promise<T>): Promise<T> {
    return this.queue(async () => {
      this.db.exec("BEGIN IMMEDIATE");
      let active = true;
      const tx = new Executor(this.db, this.statements, async (operation) => {
        if (!active) throw new Error("This SQLite transaction has ended");
        return operation();
      });
      try {
        const result = await callback(tx);
        active = false;
        this.db.exec("COMMIT");
        return result;
      } catch (error) {
        active = false;
        try {
          this.db.exec("ROLLBACK");
        } catch (rollback) {
          throw new AggregateError([error, rollback], "SQLite transaction failed, and so did undoing it");
        }
        throw error;
      }
    });
  }

  close() {
    return this.queue(async () => {
      if (this.closed) return;
      this.closed = true;
      for (const statement of this.statements.values()) statement.finalize();
      this.statements.clear();
      try {
        this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      } finally {
        this.db.close();
      }
    });
  }
}

export function openSqlite(path: string): BunSqlite {
  const db = new Database(path, { create: true, readwrite: true });
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA foreign_keys = ON");
  return new BunSqlite(db);
}
