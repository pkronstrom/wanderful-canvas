import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Leftovers } from "../src/tools/leftovers.ts";
import { holdsSecrets, reading, realPath } from "../src/tools/rules.ts";
import { findFiles, grepFiles } from "../src/tools/search.ts";

let base: string, root: string;
const oldHome = process.env.WANDERFUL_HOME;
beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "wanderful-tools-")));
  root = join(base, "project");
  process.env.WANDERFUL_HOME = join(root, ".wanderful-home");
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(process.env.WANDERFUL_HOME);
  writeFileSync(join(root, "src/a.ts"), "const plum = 1;\n");
  writeFileSync(join(root, ".env"), "KEY=plum\n");
  writeFileSync(join(root, ".env.example"), "KEY=plum-example\n");
  writeFileSync(join(base, "outside.txt"), "plum outside\n");
  symlinkSync(join(base, "outside.txt"), join(root, "link.txt"));
  symlinkSync(join(root, ".env"), join(root, "innocent.txt"));
  symlinkSync(join(root, "src/a.ts"), join(root, "fine.ts"));
});
afterAll(() => {
  rmSync(base, { recursive: true, force: true });
  if (oldHome === undefined) delete process.env.WANDERFUL_HOME;
  else process.env.WANDERFUL_HOME = oldHome;
});

test("which files hold secrets", () => {
  for (const path of [".env", ".ENV.local", "a/.ssh/config", "id_ed25519", "x/server.PEM", "credentials.json", "secrets.yaml", ".npmrc"])
    expect([path, holdsSecrets(path)]).toEqual([path, true]);
  for (const path of [".env.example", "src/keyboard.ts", "docs/secrets-of-gardening.md", "tokens.css", "monkey.ts"])
    expect([path, holdsSecrets(path)]).toEqual([path, false]);
});

test("links are followed before judging", () => {
  const judge = (path: string) => reading(root, realPath(join(root, path)));
  expect(judge("src/a.ts")).toBe("allowed");
  expect(judge("link.txt")).toBe("outside");
  expect(judge("innocent.txt")).toBe("secret");
  expect(judge("../outside.txt")).toBe("outside");
  expect(judge("../project-two/x")).toBe("outside");
  expect(judge("not/there/yet.txt")).toBe("allowed");
  expect(judge(".wanderful-home/auth.json")).toBe("refused");
});

for (const git of [false, true])
  test(`search never shows a secret or outside file (${git ? "git" : "plain folder"})`, async () => {
    if (git) {
      Bun.spawnSync(["git", "init", "-q"], { cwd: root });
      writeFileSync(join(root, ".gitignore"), "ignored.txt\n");
      writeFileSync(join(root, "ignored.txt"), "plum ignored\n");
    }
    const hits = await grepFiles(root, { pattern: "plum" });
    expect(hits).toContain("src/a.ts:1:const plum = 1;");
    expect(hits).toContain("plum-example");
    for (const hidden of ["KEY=plum\n", "outside.txt", "innocent", "ignored"]) expect(hits).not.toContain(hidden);
    expect(hits).toContain("2 files that may hold secrets");
    const files = await findFiles(root, { glob: "*.ts" });
    expect(files.split("\n").slice(0, 2)).toEqual(["fine.ts", "src/a.ts"]);
    await expect(findFiles(root, { path: ".." })).rejects.toThrow("outside the project");
  });

test("a search says when a file has more matches than it shows, and when a line was cut", async () => {
  const place = join(base, "many");
  mkdirSync(place);
  const lines = (count: number) => Array.from({ length: count }, (_, at) => `plum ${at}`).join("\n");
  writeFileSync(join(place, "fifty.txt"), lines(50));
  expect(await grepFiles(place, { pattern: "plum" })).toEndWith("fifty.txt:50:plum 49");
  writeFileSync(join(place, "a:1:more.txt"), lines(51));
  const more = await grepFiles(place, { pattern: "plum" });
  expect(more).toContain("a:1:more.txt:50:plum 49");
  expect(more).not.toContain("plum 50");
  expect(more).toEndWith("they have more: a:1:more.txt. Search in one of them with path, or use a narrower pattern.)");
  rmSync(join(place, "a:1:more.txt"));
  writeFileSync(join(place, "fifty.txt"), `${"x".repeat(500)} plum`);
  const long = await grepFiles(place, { pattern: "plum" });
  expect(long).toContain("[105 more characters in this line]");
  expect(long).toContain("Long lines were cut");
});

test("a pattern that starts with a dash, or is broken, is only a pattern", async () => {
  expect(await grepFiles(root, { pattern: "--include=x" })).toContain("No matches.");
  await expect(grepFiles(root, { pattern: "(" })).rejects.toThrow();
});

test("a project cannot start a program through its git settings", async () => {
  Bun.spawnSync(["git", "config", "core.fsmonitor", `touch ${join(base, "started")}; true`], { cwd: root });
  await findFiles(root, {});
  expect(await Bun.file(join(base, "started")).exists()).toBe(false);
  Bun.spawnSync(["git", "config", "--unset", "core.fsmonitor"], { cwd: root });
});

test("a command that is still running is found, and can be ended with what it started", async () => {
  const left = new Leftovers(join(base, "commands"));
  const run = (id: string, command: string) => spawn("/bin/bash", ["-c", left.wrap(id, command, command)], { detached: true, stdio: "ignore" });
  const quick = new Promise((done) => run("quick", "true").on("exit", done));
  await quick;
  run("slow", "sleep 30 & sleep 30");
  run("orphan", "(sleep 30 &) ; exit 0");
  await Bun.sleep(400);
  expect(left.running().map((item) => item.id).sort()).toEqual(["orphan", "slow"]);
  expect(left.running().find((item) => item.id === "slow")!.command).toBe("sleep 30 & sleep 30");
  left.end("slow");
  left.end("orphan");
  await Bun.sleep(200);
  expect(left.running()).toEqual([]);
});

test("a process number given to somebody else is left alone", async () => {
  const left = new Leftovers(join(base, "reused"));
  const other = spawn("/bin/sleep", ["30"], { detached: true, stdio: "ignore" });
  await Bun.write(join(base, "reused/old.pid"), `${other.pid}\nMon Jan  1 00:00:00 2024\n`);
  expect(left.running()).toEqual([]);
  left.end("old");
  expect(other.exitCode).toBeNull();
  other.kill("SIGKILL");
});
