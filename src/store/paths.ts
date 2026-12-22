import { chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Everything Wanderful stores. `WANDERFUL_HOME` moves it, for tests. */
export const appDir = () => process.env.WANDERFUL_HOME ?? join(homedir(), ".wanderful");

/** Where canvases without a project go, until the user chooses another place. `WANDERFUL_CANVASES` moves it, for tests. */
export const canvasesDir = () => process.env.WANDERFUL_CANVASES ?? join(homedir(), "Wanderful");

/** Creates a folder only this user can read. */
export function privateDir(path: string): string {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  chmodSync(path, 0o700);
  return path;
}
