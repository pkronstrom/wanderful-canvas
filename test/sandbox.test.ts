import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { confined, ownPorts } from "../src/tools/sandbox.ts";
import { folders } from "./helpers.ts";

let base: string, root: string;
beforeEach(() => {
  ({ base, root } = folders());
  mkdirSync(join(base, "tmp"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const run = (command: string) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync(["/bin/bash", "-c", confined(root, command, [join(root, "hidden.md")], [join(base, "tmp")])!], { cwd: root, env: { ...process.env, TMPDIR: join(base, "tmp") } });
  return { ok: exitCode === 0, text: stdout.toString() + stderr.toString() };
};

test.if(process.platform === "darwin")("a limited command writes only in the project", () => {
  writeFileSync(join(base, "far.txt"), "far");
  writeFileSync(join(base, "home/auth.json"), "key");
  symlinkSync(base, join(root, "out"));
  // What git grumbles is left out: it can come between the other words.
  expect(run("git init -q 2> /dev/null; echo \"it's\" > a.txt; echo x > ../tmp/x; echo x > /dev/null; cat a.txt ../far.txt").text).toContain("it's\nfar");
  for (const command of ["echo x > ../far.txt", "echo x > out/new.txt", "rm ../far.txt", "mv a.txt ../moved", "cat ../home/auth.json", "ls ../home", "echo x > .git/hooks/pre-commit", "git config core.pager x", "mv .git/hooks h"])
    expect([command, run(command).ok]).toEqual([command, false]);
  expect(readFileSync(join(base, "far.txt"), "utf8")).toBe("far");
  expect(existsSync(join(base, "new.txt"))).toBe(false);
  // Programs it starts are limited too.
  run("bun -e 'require(\"fs\").writeFileSync(\"../new.txt\", \"x\")'");
  expect(existsSync(join(base, "new.txt"))).toBe(false);
  expect(run("exit 3").ok).toBe(false);
  // What the user hid from agents.
  writeFileSync(join(root, "hidden.md"), "secret plan");
  for (const command of ["cat hidden.md", "cat HIDDEN.md", "grep -r plan .", "echo x > hidden.md", "cp hidden.md b.md"]) expect(run(command).text).not.toContain("secret plan");
  expect(readFileSync(join(root, "hidden.md"), "utf8")).toBe("secret plan");
});

test.if(process.platform === "darwin")("a folder with something hidden in it cannot be renamed to get at it, and can still be written in", () => {
  const { base, root } = folders();
  const dir = join(root, "apart");
  mkdirSync(join(dir, "files"), { recursive: true });
  writeFileSync(join(dir, "files/secret.md"), "hostas");
  const run = (command: string) => {
    const { exitCode, stdout } = Bun.spawnSync(["/bin/bash", "-c", confined(root, command, [join(dir, "files/secret.md")])!], { cwd: root });
    return [exitCode === 0, stdout.toString()];
  };
  expect(run("mv apart w && cat w/files/secret.md")).toEqual([false, ""]);
  expect(run("mv apart/files w && cat w/secret.md")).toEqual([false, ""]);
  expect(run("echo fine > apart/files/new.md && cat apart/files/new.md")).toEqual([true, "fine\n"]);
  rmSync(base, { recursive: true, force: true });
});

test.if(process.platform === "darwin")("a command cannot listen where Wanderful does, and can elsewhere", () => {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = probe.port!;
  probe.stop(true);
  const listen = `'${process.execPath}' -e 'for (const hostname of ["127.0.0.1", "0.0.0.0"]) Bun.serve({ hostname, port: ${port}, fetch: () => new Response() }).stop(true); process.exit(0)'`;
  expect(run(listen).ok).toBe(true);
  ownPorts.add(port);
  try {
    expect(run(listen).ok).toBe(false);
  } finally {
    ownPorts.delete(port);
  }
});
