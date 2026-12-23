import { appendFileSync, chmodSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { appDir, privateDir } from "./store/paths.ts";

const MAX = 10_000_000;
export const debugFile = () => join(appDir(), "debug.jsonl");
export const debugging = () => ["1", "true"].includes((process.env.WANDERFUL_DEBUG ?? "").toLowerCase());

/**
 * Writes one line about what the app decided, when it was started with WANDERFUL_DEBUG=1. It holds commands and the user's words, so
 * only this user can read the file, and nothing sends it anywhere. Up to two files of 10 MB are kept.
 */
export function debug(kind: string, what: Record<string, unknown>): void {
  if (!debugging()) return;
  const file = debugFile();
  try {
    privateDir(appDir());
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX) renameSync(file, `${file}.old`);
    appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), kind, ...what })}\n`, { mode: 0o600 });
    chmodSync(file, 0o600);
  } catch (error) {
    console.error("debug", error);
  }
}
