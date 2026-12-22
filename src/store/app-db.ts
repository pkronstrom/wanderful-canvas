import { basename, join } from "node:path";
import { openSqlite, type SqliteDatabase } from "../engine/sqlite.ts";
import type { ProjectInfo } from "../shared.ts";
import { privateDir } from "./paths.ts";
import { type Upgrade, upgrade } from "./upgrade.ts";

const UPGRADES: Upgrade[] = [
  (tx) =>
    tx.exec(`
      CREATE TABLE project (
        id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, name TEXT NOT NULL, opened_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
    `),
];

/** The project list and settings. */
export class AppDb {
  private constructor(private db: SqliteDatabase) {}

  static async open(dir: string): Promise<AppDb> {
    privateDir(dir);
    const db = openSqlite(join(dir, "app.db"));
    await upgrade(db, UPGRADES);
    return new AppDb(db);
  }

  projects(): Promise<ProjectInfo[]> {
    return this.db.all<ProjectInfo>("SELECT id, name, path, opened_at AS openedAt FROM project ORDER BY opened_at DESC");
  }

  project(id: string): Promise<ProjectInfo | undefined> {
    return this.db.get<ProjectInfo>("SELECT id, name, path, opened_at AS openedAt FROM project WHERE id = ?", id);
  }

  /** The project for a folder (a real path), added on first use. */
  async projectAt(path: string): Promise<ProjectInfo> {
    await this.db.run(
      `INSERT INTO project VALUES (?, ?, ?, ?) ON CONFLICT (path) DO UPDATE SET opened_at = excluded.opened_at`,
      crypto.randomUUID(),
      path,
      basename(path) || path,
      Date.now(),
    );
    return (await this.db.get<ProjectInfo>("SELECT id, name, path, opened_at AS openedAt FROM project WHERE path = ?", path))!;
  }

  async setting<T>(key: string): Promise<T | undefined> {
    const row = await this.db.get<{ value: string }>("SELECT value FROM setting WHERE key = ?", key);
    return row && (JSON.parse(row.value) as T);
  }

  async set(key: string, value: unknown): Promise<void> {
    if (value === undefined) await this.db.run("DELETE FROM setting WHERE key = ?", key);
    else await this.db.run("INSERT OR REPLACE INTO setting VALUES (?, ?)", key, JSON.stringify(value));
  }

  close() {
    return this.db.close();
  }
}

