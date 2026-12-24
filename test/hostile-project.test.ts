import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findFiles } from "../src/tools/search.ts";
import { hidesLetters } from "../src/tools/commands.ts";
import { holdsSecrets, steers } from "../src/tools/rules.ts";
import { confined } from "../src/tools/sandbox.ts";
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

test("sign-ins that lie in a project are secrets, and ordinary files are not", () => {
  for (const path of [".envrc", ".env-prod", ".env.production", "secrets.prod.yaml", "credentials-old.json", "secrets", "x.tfstate", "x.tfstate.backup", "prod.tfvars", "/a/.git/config", ".dev.vars", ".secrets.json", "app-secrets.yaml", "\u017fecrets.json"]) expect([path, holdsSecrets(path)]).toEqual([path, true]);
  for (const path of ["src/config", "environment.ts", "secrets-of-gardening.md", "secretary.json", "main.tf", ".environment", "secrets.example.yaml", "credentials.sample.json", ".env-example", ".env.local.example", ".env.d.ts"]) expect([path, holdsSecrets(path)]).toEqual([path, false]);
});

test("what other programs run or agents follow is not changed without a question", () => {
  for (const path of ["AGENTS.md", "sub/CLAUDE.md", ".agents/skills/a/SKILL.md", ".husky/pre-commit", ".vscode/tasks.json", ".claude/settings.json", ".mcp.json", ".envrc", ".git/config", ".GIT/hooks/x", "AGENT\u017f.md", ".github/workflows/ci.yml", "GEMINI.md"]) expect([path, steers(path)]).toEqual([path, true]);
  for (const path of ["src/agents.ts", "README.md", "docs/git.md", ".gitignore", ".github/ISSUE_TEMPLATE.md", "package.json"]) expect([path, steers(path)]).toEqual([path, false]);
});

test("letters that cannot be seen are noticed in a command", () => {
  for (const sign of ["\u202e", "\u061c", "\u2060", "\u00ad", "\u2028", "\u3164", "\u00a0", "\u{e0041}"]) expect([sign, hidesLetters(`echo a${sign}b`)]).toEqual([sign, true]);
  expect(hidesLetters("echo päivää")).toBe(false);
});

test.if(process.platform === "darwin")("a limited command gets no sign-ins of other programs and no keys", () => {
  const home = join(base, "user");
  const files = [".netrc", ".claude.json", ".codex/auth.json", ".zsh_history"];
  for (const file of files) {
    mkdirSync(join(home, file, ".."), { recursive: true });
    writeFileSync(join(home, file), "private words");
  }
  process.env.SOME_API_KEY = "private words";
  process.env.SOME_KEY_2 = "private words";
  process.env.SOME_PLAIN = "plain words";
  try {
    const line = `${files.map((file) => `cat ${join(home, file)}`).join("; ")}; echo "$SOME_API_KEY$SOME_KEY_2"; echo "$SOME_PLAIN"`;
    const out = join(base, "out");
    Bun.spawnSync(["/bin/bash", "-c", confined(root, line, [], [], [], home)!], { cwd: root, env: process.env, stdout: Bun.file(out), stderr: "ignore" });
    expect(readFileSync(out, "utf8").trim()).toBe("plain words");
  } finally {
    delete process.env.SOME_API_KEY;
    delete process.env.SOME_KEY_2;
    delete process.env.SOME_PLAIN;
  }
});
