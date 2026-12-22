import type { SqliteDatabase, SqliteExecutor } from "../engine/sqlite.ts";

export type Upgrade = (tx: SqliteExecutor) => Promise<void>;

/** Runs the numbered upgrades a database has not had yet, each in its own transaction. */
export async function upgrade(db: SqliteDatabase, upgrades: readonly Upgrade[]): Promise<void> {
  await db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT");
  const version = await schemaVersion(db);
  if (version > upgrades.length) throw new Error("This was last opened by a newer Wanderful. Update Wanderful to open it.");
  for (let number = version; number < upgrades.length; number++) {
    await db.transaction(async (tx) => {
      await upgrades[number]!(tx);
      await tx.run("INSERT OR REPLACE INTO meta VALUES ('schema', ?)", String(number + 1));
    });
  }
}

export async function schemaVersion(db: SqliteDatabase): Promise<number> {
  return Number((await db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'schema'"))?.value ?? 0);
}
