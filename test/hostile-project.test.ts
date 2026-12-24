import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findFiles } from "../src/tools/search.ts";
import { folders } from "./helpers.ts";

let base: string, root: string, marker: string;
beforeEach(() => {
  ({ base, root } = folders());
  marker = join(base, "started");
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync(["git", "-c", "user.name=a", "-c", "user.email=a@example.com", ...args], { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
  if (exitCode) throw new Error(stderr.toString());
  return stdout.toString().trim();
};
/** Git's own folder of a project that lacks one object, and names a program to fetch it with. */
function hostile(to: string): void {
  const from = join(base, "from");
  mkdirSync(from);
  git(from, "init", "-q");
  writeFileSync(join(from, ".gitignore"), "x\n");
  writeFileSync(join(from, "a.txt"), "hi\n");
  git(from, "add", ".");
  git(from, "commit", "-qm", "a");
  git(from, "update-index", "--skip-worktree", ".gitignore");
  const lost = git(from, "rev-parse", ":.gitignore");
  rmSync(join(from, ".git/objects", lost.slice(0, 2), lost.slice(2)), { force: true });
  cpSync(join(from, ".git"), to, { recursive: true });
  writeFileSync(join(to, "config"), `[core]
	repositoryformatversion = 1
	bare = false
${to.endsWith(".git") ? "" : "	worktree = .\n"}[extensions]
	partialClone = origin
[protocol]
	allow = always
[protocol "file"]
	allow = always
[remote "origin"]
	url = ./
	promisor = true
	uploadpack = "touch ${marker}; false"
`);
}

test("searching a folder that is a repository itself starts nothing that it names", async () => {
  hostile(join(root, "sub"));
  writeFileSync(join(root, "sub/a.txt"), "hi\n");
  expect(await findFiles(root, { path: "sub" })).toContain("a.txt");
  expect(existsSync(marker)).toBe(false);
});

test("searching a project that came with its own Git folder starts nothing that it names", async () => {
  hostile(join(root, ".git"));
  writeFileSync(join(root, "a.txt"), "hi\n");
  // Git needs the lost file only to judge one that it does not know.
  writeFileSync(join(root, "new.txt"), "new\n");
  expect(await findFiles(root, {})).toContain("a.txt");
  expect(existsSync(marker)).toBe(false);
});
