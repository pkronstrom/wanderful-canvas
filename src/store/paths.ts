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

/**
 * Whose own skills are looked at. A copy with data of its own, as in tests, looks in nobody's: `WANDERFUL_SKILLS` names a
 * folder that stands in for the home folder there.
 */
export const personalHome = (): string | undefined => process.env.WANDERFUL_SKILLS ?? (process.env.WANDERFUL_HOME === undefined ? homedir() : undefined);
