import { chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Everything Wanderful stores. `WANDERFUL_HOME` moves it, for tests. */
export const appDir = () => process.env.WANDERFUL_HOME ?? join(homedir(), ".wanderful");

/** Creates a folder only this user can read. */
export function privateDir(path: string): string {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  chmodSync(path, 0o700);
  return path;
}
