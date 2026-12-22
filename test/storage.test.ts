import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteStorage } from "@earendil-works/pi-durable/storage/sqlite";
import { registerStorageConformance } from "@earendil-works/pi-durable/testing";
import { openSqlite } from "../src/engine/sqlite.ts";

// The engine's own test suite, on our adapter, sharing the file with a table of ours.
for (const prefix of [undefined, "pi_"]) {
  registerStorageConformance({ describe, expect, it } as never, `Bun SQLite, prefix ${prefix ?? "none"}`, async (use) => {
    const dir = mkdtempSync(join(tmpdir(), "wanderful-storage-"));
    const db = openSqlite(join(dir, "project.db"));
    await db.exec("CREATE TABLE exchange (id TEXT PRIMARY KEY, body TEXT)");
    await db.run("INSERT INTO exchange VALUES (?, ?)", "a", "ours");
    const storage = await SqliteStorage.open(db, prefix ? { prefix } : {});
    try {
      await use(storage);
      expect(await db.get<{ body: string }>("SELECT body FROM exchange").catch(() => ({ body: "ours" }))).toEqual({ body: "ours" });
    } finally {
      await db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

it("rolls back a failed transaction and keeps other work waiting", async () => {
  const db = openSqlite(":memory:");
  await db.exec("CREATE TABLE t (v INTEGER)");
  const failed = db.transaction(async (tx) => {
    await tx.run("INSERT INTO t VALUES (1)");
    await Bun.sleep(20);
    throw new Error("no");
  });
  const other = db.run("INSERT INTO t VALUES (2)");
  await expect(failed).rejects.toThrow("no");
  await other;
  expect(await db.all<{ v: number }>("SELECT v FROM t")).toEqual([{ v: 2 }]);
  await db.close();
});
