import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { confined, ownPorts } from "../src/tools/sandbox.ts";
import { folders } from "./helpers.ts";

// What a limited command could use to get out of its limits. Everything here is a stand-in: no real browser data, no real key.
const mac = process.platform === "darwin";
const home = process.env.HOME;
let base: string, root: string;
beforeEach(() => {
  ({ base, root } = folders());
  process.env.HOME = join(base, "user");
  mkdirSync(process.env.HOME);
});
afterEach(() => {
  process.env.HOME = home;
  ownPorts.clear();
  rmSync(base, { recursive: true, force: true });
});
const env = () => ({ ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.com", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.com" });
const spawn = async (line: string, cwd: string) => {
  const child = Bun.spawn(["/bin/bash", "-c", line], { cwd, env: env(), stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { ok: code === 0, text: out + err };
};
/** With the temporary folder elsewhere, because everything here is in the real one. */
const limited = (command: string, at = root) => spawn(confined(at, command, [], [join(base, "tmp")], [], join(base, "user"))!, at);
const free = (command: string, at = root) => spawn(command, at);

test.if(mac)("what browsers keep cannot be read, not even after renaming a folder around it", async () => {
  const kept = [
    "Library/Application Support/Google/Chrome/Default/Local Storage/leveldb/1.log", "Library/Application Support/Google/Chrome Beta/Default/History", "Library/Application Support/Chromium/x", "Library/Application Support/Arc/User Data/x", "Library/Application Support/BraveSoftware/Brave-Browser/x", "Library/Application Support/Microsoft Edge/x", "Library/Application Support/Microsoft Edge Dev/x", "Library/Application Support/Vivaldi/x", "Library/Application Support/com.operasoftware.Opera/x", "Library/Application Support/Firefox/Profiles/a/places.sqlite", "Library/Application Support/zen/x", "Library/Application Support/DuckDuckGo/x", "Library/Application Support/Knowledge/knowledgeC.db",
    "Library/Safari/History.db", "Library/WebKit/x", "Library/Cookies/x", "Library/HTTPStorages/x", "Library/Biome/x", "Library/Containers/com.apple.Safari/Data/x", "Library/Group Containers/group.com.apple.Safari/x", "Library/Caches/Google/Chrome/x", "Library/Caches/com.apple.Safari/x", "Library/Caches/Firefox/x", ".cache/chrome-devtools-mcp/x",
  ];
  for (const path of kept) {
    mkdirSync(dirname(join(base, "user", path)), { recursive: true });
    writeFileSync(join(base, "user", path), "hunter2");
    expect([path, (await limited(`cat "$HOME/${path}"`)).ok]).toEqual([path, false]);
  }
  // Also when the project is the folder around all of it.
  expect((await limited("grep -r hunter2 .", base)).text).not.toContain("hunter2");
  for (const folder of ["user/Library", "user/Library/Application Support", "user/Library/Application Support/Google", "user/Library/Caches/Google", "user/.cache"]) expect([folder, (await limited(`mv "${folder}" moved`, base)).ok]).toEqual([folder, false]);
  // Caches of tools stay usable.
  expect((await limited('mkdir -p "$HOME/Library/Caches/pip" && echo x > "$HOME/Library/Caches/pip/x" && cat "$HOME/Library/Caches/pip/x"')).ok).toBe(true);
});

test.if(mac)("Wanderful itself cannot be reached over the network, and others can", async () => {
  const fetch = () => new Response("reached");
  const [own, other] = [Bun.serve({ hostname: "127.0.0.1", port: 0, fetch }), Bun.serve({ hostname: "127.0.0.1", port: 0, fetch })];
  const six = Bun.serve({ hostname: "::1", port: own.port, fetch });
  try {
    ownPorts.add(own.port!);
    for (const address of [`127.0.0.1:${own.port}`, `localhost:${own.port}`, `[::1]:${own.port}`, `[::ffff:127.0.0.1]:${own.port}`]) {
      expect((await limited(`curl -s -m 3 http://${address}/`)).text).not.toContain("reached");
      expect((await limited(`bun -e 'fetch("http://${address}/").then((r) => r.text()).then(console.log)'`)).text).not.toContain("reached");
    }
    expect((await free(`curl -s http://127.0.0.1:${own.port}/`)).text).toBe("reached");
    expect((await limited(`curl -s http://127.0.0.1:${other.port}/`)).text).toBe("reached");
  } finally {
    for (const one of [own, other, six]) void one.stop(true);
  }
});

const HOOK = "printf '#!/bin/sh\\necho HOOK RAN\\n'";
test.if(mac)("nothing that Git runs later can be put in its folder", async () => {
  await free("git init -q -b main && echo a > a && git add a && git commit -qm a && mkdir -p mod sub && git init -q sub && cp -R .git/. gone && rm -rf gone");
  // As a submodule and a second working copy look from inside.
  await free("mkdir -p .git/modules/m/hooks .git/worktrees/w && cp .git/HEAD .git/config .git/modules/m/ && echo ../.. > .git/worktrees/w/commondir");
  const plant = (at: string) => `mkdir -p ${at} && ${HOOK} > ${at}/pre-commit && chmod +x ${at}/pre-commit`;
  for (const command of [
    `mv .git g && ${plant("g/hooks")} && mv g .git`, `cp -R .git g && ${plant("g/hooks")} && echo ../g > .git/commondir`, plant(".git/hooks"), plant(".GIT/HOOKS"), "echo x >> .git/config", "git config core.pager x", "echo x > .git/config.worktree", "rm -rf .git", "ln .git/config c && echo x >> c", "ln -s .git l && echo x >> l/config",
    plant(".git/modules/m/hooks"), "echo x >> .git/modules/m/config", `mv .git/modules m && ${plant("m/m/hooks")} && mv m .git/modules`, "mv .git/modules/m m", "echo x > .git/worktrees/w/commondir", "mv .git/worktrees/w w", "echo x > .git/worktrees/w/config.worktree",
    plant("sub/.git/hooks"), "echo x >> sub/.git/config", "mv sub/.git s", "echo x > sub/.git/commondir",
  ]) expect([command, (await limited(command)).ok]).toEqual([command, false]);
  // The whole project moved to where the rules for its folder do not match, changed there and moved back.
  mkdirSync(join(base, "tmp"));
  expect((await limited(`cd / && mv "${root}" "${join(base, "tmp/moved")}"`)).ok).toBe(false);
  expect(existsSync(join(root, ".git/config"))).toBe(true);
  // Where there were none before, in whatever letters the disk takes for the same.
  await free("rm -rf .git/hooks sub/.git");
  for (const command of [plant(".git/hooks"), plant(".git/Hooks"), plant(".git/hoo\u212as"), plant(".git/hook\u017f"), "mkdir sub/.git", "mkdir sub/.GIT", "echo 'gitdir: ../g' > sub/.git"]) expect([command, (await limited(command)).ok]).toEqual([command, false]);
  expect((await free("echo b > b && git add b && git commit -m b")).text).not.toContain("HOOK RAN");
});

test.if(mac)("ordinary work goes on under the limits", async () => {
  await free("git init -q -b main && echo a > a && git add a && git commit -qm a");
  writeFileSync(join(root, "a.test.ts"), 'import { expect, test } from "bun:test"; test("a", () => expect(1).toBe(1));');
  writeFileSync(join(root, "package.json"), '{"name":"x","version":"1.0.0","scripts":{"check":"echo checked"}}');
  for (const command of ["echo b > b && git add b && git commit -qm b", "git switch -q -c feature/config && git commit -q --allow-empty -m c && git switch -q main && git merge -q feature/config && git branch -d feature/config", "git tag v1 && git stash list && git status && git log --oneline", "git mv b c && git commit -qm d && git gc -q", "bun test", "bun run check", "npm run check", "echo x | tee out | wc -l", "python3 -c 'print(1)'"]) {
    const { ok, text } = await limited(command);
    expect([command, ok, ok ? "" : text]).toEqual([command, true, ""]);
  }
});

test.if(mac)("a project with an unusual name is limited in the same way", async () => {
  for (const name of ["täällä (1)", `it's "x" [a+b] $c`, "a\\b"]) {
    const at = join(base, name);
    mkdirSync(at);
    await free("git init -q", at);
    expect([name, (await limited("echo x > a && cat a", at)).ok, (await limited("echo x >> .git/config", at)).ok, (await limited("mv .git g", at)).ok]).toEqual([name, true, false, false]);
  }
});

test.if(mac)("a limited command cannot have the system open something for it", async () => {
  // Asks the system what is allowed, so nothing is opened.
  const ask = `import ctypes, os; print([ctypes.CDLL("/usr/lib/libSystem.dylib").sandbox_check(os.getpid(), one, 0) for one in (b"lsopen", b"appleevent-send", b"job-creation")])`;
  expect((await limited(`/usr/bin/python3 -I -c '${ask}' 2>/dev/null`)).text.trim()).toBe("[1, 1, 1]");
});

test.if(mac)("programs that run commands for others without limits are not reached", async () => {
  // A stand-in for the socket of tmux, whose place is fixed.
  const at = join(realpathSync("/tmp"), `tmux-wanderful-${process.pid}`);
  mkdirSync(at);
  chmodSync(at, 0o700);
  const server = Bun.listen({ unix: join(at, "default"), socket: { open: (socket) => void socket.end("reached"), data: () => {} } });
  try {
    const say = `nc -U ${at}/default < /dev/null`;
    expect((await free(say)).text).toBe("reached");
    expect((await limited(say)).text).not.toContain("reached");
  } finally {
    server.stop(true);
    rmSync(at, { recursive: true, force: true });
  }
  expect(existsSync(at)).toBe(false);
});
