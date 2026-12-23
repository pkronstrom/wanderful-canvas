import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { debug, debugFile } from "../src/debug.ts";
import { folders, openProject } from "./helpers.ts";

const { base } = folders();
afterEach(() => {
  delete process.env.WANDERFUL_DEBUG;
  rmSync(debugFile(), { force: true });
});

test("what Auto decides, and what the user then says, is written down only with the debug switch", async () => {
  debug("auto", { command: "ls" });
  expect(existsSync(debugFile())).toBe(false);

  process.env.WANDERFUL_DEBUG = "1";
  const p = await openProject(base);
  await p.ask("Say hello");
  await p.ended();
  await p.project.setMode(p.id, "auto");
  await p.do(["bash", { command: "git status" }]);
  await p.ended();
  for (const allow of [true, false]) {
    await p.do(["bash", { command: `rm -f nothing-${allow}` }]);
    const { ask } = await p.asked();
    await p.project.decide(p.id, ask!.action, ask!.key, allow, false);
    await p.ended();
  }
  await p.project.close();
  const lines = readFileSync(debugFile(), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  expect(lines.map(({ kind, command, by, allow }) => [kind, command, by, allow])).toEqual([
    ["auto", "git status", "rule", true],
    ["auto", "rm -f nothing-true", "rule", false], ["auto-answer", "rm -f nothing-true", undefined, true],
    ["auto", "rm -f nothing-false", "rule", false], ["auto-answer", "rm -f nothing-false", undefined, false],
  ]);
  expect(statSync(debugFile()).mode & 0o777).toBe(0o600);
  rmSync(base, { recursive: true, force: true });
});
