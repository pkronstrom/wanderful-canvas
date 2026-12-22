import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string;
beforeEach(() => void ({ base, root } = folders()));
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
  delete process.env.WANDERFUL_HOME;
});

test("a scratch canvas starts with its brief, sends it with the first question, and tells what changed since", async () => {
  const p = await openProject(base);
  try {
    const { tab, conversation } = await p.project.scratch("Checkout redesign", "Goal: fewer people give up.", p.fake.model);
    const changed = () => p.project.pickup(tab, { all: false });
    expect(await changed()).toBe(`Checkout redesign — changes since launch\nThe brief is as it was at launch: ${tab.slice(0, 8)}\n(Nothing yet.)`);
    expect(await p.project.pickup(tab, { all: true })).toContain('brief ');
    const done = (id: string) => p.until("the end", () => p.view(id).exchanges.at(-1)?.closed && p.view(id).exchanges.at(-1)!);
    await p.project.ask(conversation, "q1", "Which one?", [`${tab}-brief`]);
    const first = await done(conversation);
    expect(p.fake.sent.at(-1)).toContain("fewer people give up");
    await p.project.branch({ id: "bbbbbbbb-guest", from: first.id, questionId: "q2", question: `DO ${JSON.stringify([["canvas_put", { text: "# Friction\n\nAccounts put people off" }]])}` });
    await done("bbbbbbbb-guest");
    await p.project.addItem({ id: "cccccccc-n", tab, kind: "note", text: "# Mine\n\nGuest first", pin: true });
    await p.project.addItem({ id: "dddddddd-n", tab, kind: "note", text: "# Surprise party" });
    await p.project.setPrivate("dddddddd-n", true);
    await p.project.addItem({ id: "eeeeeeee-n", kind: "note", text: "# On another canvas" });
    const tree = await changed();
    expect(tree).toContain('├─ Added note cccccccc "Mine" [added by the user, pinned by the user]\n│     Guest first');
    expect(tree).toMatch(/└─ Conversation bbbbbbbb .*\n(.*\n)*.*└─ Added note \w{8} "Friction" \[made by an agent\]/);
    expect(tree).toContain("1 more is hidden from agents by the user.");
    for (const not of ["Surprise", "another canvas", "note " + tab.slice(0, 8)]) expect(tree).not.toContain(not);
    expect(await p.project.pickup(tab, { open: "cccccccc" })).toStartWith(`File: ${realpathSync(join(root, ".wanderful", "Mine.md"))}\n[added by the user, pinned by the user]\n`);
    for (const not of ["dddddddd", "eeeeeeee"]) await expect(p.project.pickup(tab, { open: not })).rejects.toThrow("There is no");
    await p.project.editItem(`${tab}-brief`, "# Brief: Checkout redesign\n\nNew goal");
    expect(await changed()).toContain("Revised brief");
    expect(p.project.tabLike(tab.slice(0, 8))).toBe(tab);
    await p.project.removeTab(tab, true);
    expect(() => p.project.tabLike(tab.slice(0, 8))).toThrow("was removed");
  } finally {
    await p.project.close();
  }
});

test("the commands start Wanderful when it is not running, use it when it is, and never print the key", async () => {
  const home = join(base, "cli-home");
  mkdirSync(join(root, "deep"), { recursive: true });
  Bun.spawnSync(["git", "init", "-q"], { cwd: root });
  const run = async (args: string[], brief = "") => {
    const one = Bun.spawn([process.execPath, join(import.meta.dir, "../src/main.ts"), ...args], { cwd: join(root, "deep"), env: { ...process.env, WANDERFUL_HOME: home, WANDERFUL_PORT: "0" }, stdin: new Blob([brief]), stdout: "pipe", stderr: "pipe" });
    const [out, error] = await Promise.all([new Response(one.stdout).text(), new Response(one.stderr).text()]);
    return { out, error, code: await one.exited };
  };
  const file = join(home, "server.json");
  try {
    const made = await run(["new", "--name", "Side", "--ask", "Why?", "--brief", "-", "--no-open"], "Goal: learn");
    expect([made.error, made.code]).toEqual(["", 0]);
    const { secret, pid } = JSON.parse(readFileSync(file, "utf8")) as { secret: string; pid: number };
    const id = /Canvas: (\S+)/.exec(made.out)![1]!;
    expect(made.out).toMatch(/Link: http:\/\/127\.0\.0\.1:\d+\/#project=\S+&tab=\S+&in=\S+&ask=Why%3F\n/);
    const tree = await run(["tree", id]);
    expect(tree.out).toContain('"Brief: Side"');
    expect((await run(["read", id, /brief (\w{8})/.exec(tree.out)![1]!])).out).toContain("Goal: learn");
    expect(await run(["changed", "nothing-here"])).toMatchObject({ code: 1, error: "There is no such canvas.\n" });
    for (const text of [made.out, tree.out, readFileSync(join(home, "server.log"), "utf8")]) expect(text).not.toContain(secret);
    expect(statSync(join(home, "server.log")).mode & 0o077).toBe(0);
    // The project is the whole worktree, not the folder we were in.
    expect(existsSync(join(root, ".wanderful"))).toBe(true);
    // The same one was used all along.
    expect(JSON.parse(readFileSync(file, "utf8")).pid).toBe(pid);
  } finally {
    if (existsSync(file)) process.kill(JSON.parse(readFileSync(file, "utf8")).pid, "SIGTERM");
    await Bun.sleep(300);
  }
}, 20_000);
