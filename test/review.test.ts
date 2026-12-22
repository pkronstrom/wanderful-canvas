// One test for each defect found in the review of 2026-12-22.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { realPath, reading } from "../src/tools/rules.ts";
import { Leftovers } from "../src/tools/leftovers.ts";
import { findFiles, grepFiles } from "../src/tools/search.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string;
let app: Awaited<ReturnType<typeof openProject>> | undefined;
beforeEach(() => void ({ base, root } = folders()));
afterEach(async () => {
  await app?.project.close().catch(() => {});
  app = undefined;
  rmSync(base, { recursive: true, force: true });
});

test("a link to a missing file outside the project counts as outside", async () => {
  symlinkSync(join(base, "victim"), join(root, "notes.txt"));
  symlinkSync("loop-b", join(root, "loop-a"));
  symlinkSync("loop-a", join(root, "loop-b"));
  expect(reading(root, realPath(join(root, "notes.txt")))).toBe("outside");
  expect(reading(root, realPath(join(root, "loop-a")))).toBe("outside");
  app = await openProject(base);
  await app.do(["write", { path: "ok.txt", content: "1" }]);
  const { ask } = await app.asked();
  await app.project.decide(app.id, ask!.action, ask!.key, true, true);
  await app.ended();
  await app.do(["write", { path: "notes.txt", content: "x" }]);
  expect((await app.asked()).ask).toMatchObject({ reason: "Create a file outside the project", canAllowAll: false, target: join(base, "victim") });
  expect(existsSync(join(base, "victim"))).toBe(false);
});

test("the question shows every edit, however the model wrote it down", async () => {
  writeFileSync(join(root, "a.txt"), "one");
  app = await openProject(base);
  const edit = (oldText: string, newText: string) => ({ oldText, newText });
  const cases: [Record<string, unknown>, unknown[], string][] = [
    [edit("one", "two"), [{ before: "one", after: "two" }], "two"],
    [{ edits: JSON.stringify([edit("two", "three")]) }, [{ before: "two", after: "three" }], "three"],
    [{ edits: edit("three", "four") }, [{ before: "three", after: "four" }], "four"],
    [{ edits: [edit("f", "F")], ...edit("our", "OUR") }, [{ before: "f", after: "F" }, { before: "our", after: "OUR" }], "FOUR"],
  ];
  for (const [args, shown, result] of cases) {
    await app.do(["edit", { path: "a.txt", ...args }]);
    const tool = await app.asked();
    expect(tool.change).toEqual(shown as never);
    await app.project.decide(app.id, tool.ask!.action, tool.ask!.key, true, false);
    await app.ended();
    expect(readFileSync(join(root, "a.txt"), "utf8")).toBe(result);
    expect(app.tools()[0]!.change).toEqual(shown as never);
  }
});

test("a record from before the computer restarted never ends somebody else's program", async () => {
  const other = Bun.spawn(["/bin/bash", "-c", "sleep 20 & echo $!; disown"], { stdout: "pipe", detached: true });
  const member = Number((await other.stdout.getReader().read().then(({ value }) => new TextDecoder().decode(value))).trim());
  await other.exited;
  const dir = join(base, "commands");
  const leftovers = new Leftovers(dir);
  writeFileSync(join(dir, "5.cmd"), "npm test");
  writeFileSync(join(dir, "5.pid"), `${other.pid}\nMon Jan  5 10:00:00 2026\nanother-start\n`);
  leftovers.end("5");
  expect(leftovers.running()).toEqual([]);
  expect(() => process.kill(member, 0)).not.toThrow();
  process.kill(member, "SIGKILL");
});

test("after a crash during a command, later changes of the same answer do not go ahead", async () => {
  const child = Bun.spawn(["bun", join(import.meta.dir, "crash-child.ts"), base, "round"], { env: process.env, stdout: "pipe", stderr: "inherit" });
  let said = "";
  for await (const chunk of child.stdout) if ((said += new TextDecoder().decode(chunk)).includes("READY")) break;
  child.kill("SIGKILL");
  await child.exited;
  app = await openProject(base);
  await app.until("the choice", () => app!.last().state === "held", 9000);
  expect(app.tools().map((tool) => tool.state)).toEqual(["interrupted", "refused"]);
  expect(existsSync(join(root, "after.txt"))).toBe(false);
  expect(app.view().conversation.allowChanges).toBe(false);
}, 20_000);

test("a failed question can be tried again with others behind it, and closes with the next one", async () => {
  app = await openProject(base);
  await Promise.all([app.ask("FAIL"), app.ask("second")]);
  const [failed, second] = await app.until("both", () => app!.view().exchanges.every((item) => ["failed", "stopped"].includes(item.state)) && app!.view().exchanges);
  expect(failed).toMatchObject({ state: "failed", closed: false });
  expect(second).toMatchObject({ state: "stopped", closed: true, sent: false });
  await app.project.again(app.id);
  await app.until("the second failure", () => app!.view().exchanges[0]!.state === "failed");
  await app.ask("third");
  await app.ended();
  expect(app.view().exchanges.every((item) => item.closed)).toBe(true);
});

test("the question names where a link leads", async () => {
  mkdirSync(join(base, ".ssh"));
  writeFileSync(join(base, ".ssh/id_rsa"), "k");
  symlinkSync(join(base, ".ssh/id_rsa"), join(root, "readme.md"));
  app = await openProject(base);
  await app.do(["read", { path: "readme.md" }]);
  expect((await app.asked()).ask!.target).toBe(join(base, ".ssh/id_rsa"));
});

test("after a storage error the project can be opened again and goes on", async () => {
  let failed = false;
  app = await openProject(base, 100, () => void (failed = true));
  await app.ask("LONG");
  await app.until("words", () => app!.answer());
  (app.project as unknown as { db: { db: { db: { exec(sql: string): void } } } }).db.db.db.exec("PRAGMA query_only = 1");
  await app.until("the failure", () => failed, 8000);
  app = await openProject(base);
  await app.ended();
  expect(app.answer()).toEndWith("END");
}, 20_000);

test("search understands full paths and single files, and says when a folder is missing", async () => {
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.ts"), "plum\n");
  writeFileSync(join(root, ".env"), "plum\n");
  for (const git of [false, true]) {
    if (git) Bun.spawnSync(["git", "init", "-q"], { cwd: root });
    for (const path of ["src", join(root, "src"), "src/a.ts"]) expect(await grepFiles(root, { pattern: "plum", path })).toBe("src/a.ts:1:plum");
    expect(await findFiles(root, { path: "src/a.ts" })).toBe("src/a.ts");
    expect(findFiles(root, { path: "srcc" })).rejects.toThrow("There is no srcc");
    expect(await grepFiles(root, { pattern: "plum", path: ".env" })).toStartWith("No matches.");
  }
});

test("of two answers to one question the first counts, also in the record", async () => {
  app = await openProject(base);
  await app.do(["bash", { command: "echo hi > ran" }]);
  const { ask } = await app.asked();
  const both = await Promise.allSettled([true, false].map((allow) => app!.project.decide(app!.id, ask!.action, ask!.key, allow, false)));
  expect(both.map((item) => item.status)).toEqual(["fulfilled", "rejected"]);
  await app.ended();
  expect(existsSync(join(root, "ran"))).toBe(true);
  const { db } = (app.project as unknown as { db: { db: { all(sql: string): Promise<unknown[]> } } }).db;
  expect(await db.all("SELECT allowed FROM approval")).toEqual([{ allowed: 1 }]);
});
