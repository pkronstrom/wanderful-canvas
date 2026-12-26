import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHANGES, stampOf, type Wanted } from "../src/outside.ts";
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
    expect(await p.project.pickup(tab, { open: "cccccccc" })).toStartWith(`File: ${realpathSync(join(root, ".wanderful", "Checkout redesign", "Mine.md"))}\n[added by the user, pinned by the user]\n`);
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

test("an agent in another program changes a canvas like the page does, and it never passes for the user", async () => {
  let p = await openProject(base);
  try {
    const { tab, conversation } = await p.project.scratch("Side", "Goal: learn", p.fake.model);
    const go = (what: string, wanted: Wanted) => CHANGES[what]!(p.project, tab, wanted);
    const box = (id: string) => p.map().items.find((one) => one.id.startsWith(id))!;
    const idIn = (text: string) => /(\w{8}) "/.exec(text)![1]!;
    const link = idIn(await go("add", { kind: "link", text: "https://video.example/1", to: conversation.slice(0, 8) }));
    expect(box(link)).toMatchObject({ kind: "link", text: "https://video.example/1", outside: "added", attached: [conversation], tab });
    const note = idIn(await go("add", { kind: "note", text: "# Theirs\n\nOne" }));
    await p.project.addItem({ id: "cccccccc-n", tab, kind: "note", text: "# Mine\n\nGuest first" });
    const stamp = async (id: string) => /Stamp: (\w+)/.exec(await p.project.pickup(tab, { open: id }))![1]!;

    // An update needs the words as they are now, in the app and in the file.
    const old = await stamp("cccccccc");
    await p.project.editItem("cccccccc-n", "# Mine\n\nGuest second");
    await expect(go("update", { box: "cccccccc", text: "# Lost", stamp: old })).rejects.toThrow("changed since you read it");
    const read = await stamp("cccccccc");
    writeFileSync(join(root, ".wanderful", "Side", "Mine.md"), "# Mine\n\nGuest third");
    await expect(go("update", { box: "cccccccc", text: "# Lost", stamp: read })).rejects.toThrow("changed since you read it");
    expect(box("cccccccc")).toMatchObject({ text: "# Mine\n\nGuest third", outside: undefined });
    const told = await go("update", { box: "cccccccc", text: "# Mine\n\nGuest fourth", stamp: await stamp("cccccccc") });
    expect(told).toContain(`Stamp: ${stampOf(box("cccccccc").stamp)}`);
    expect(box("cccccccc")).toMatchObject({ text: "# Mine\n\nGuest fourth", outside: "changed" });
    const tree = await p.project.pickup(tab, { all: true });
    expect(tree).toContain('"Mine" [added by the user, changed by an agent in another program]');
    expect(tree).toContain('"Theirs" [added by an agent in another program]');
    await expect(go("update", { box: link, text: "x", stamp: "none" })).rejects.toThrow("Only notes");

    await go("remove", { box: note });
    expect(box(note).removed).toBe(true);
    await expect(go("remove", { box: note })).rejects.toThrow("There is no");
    await go("restore", { box: note });
    expect(box(note)).toMatchObject({ removed: false, text: "# Theirs\n\nOne", outside: "added" });
    await go("connect", { box: note, to: conversation });
    expect(box(note).attached).toEqual([conversation]);
    await go("disconnect", { box: note, to: conversation });
    expect(box(note).attached).toEqual([]);
    await go("rename", { box: conversation, name: "Asked" });
    await go("rename", { name: "Aside" });
    expect([p.view(conversation).conversation.name, p.map().tabs.find((one) => one.id === tab)!.name]).toEqual(["Asked", "Aside"]);

    // What is hidden, or on another canvas, is not there.
    await p.project.setPrivate("cccccccc-n", true);
    await p.project.addItem({ id: "eeeeeeee-n", kind: "note", text: "# Elsewhere" });
    for (const ref of ["cccccccc", "eeeeeeee", "ccc", ""]) for (const what of ["remove", "update"]) await expect(go(what, { box: ref, text: "x", stamp: "none" })).rejects.toThrow("There is no");
    // Nor does a hidden branch go along with what it branched from.
    await p.project.ask(conversation, "q1", "Which one?");
    const first = await p.until("the end", () => p.view(conversation).exchanges.at(-1)?.closed && p.view(conversation).exchanges.at(-1)!);
    await p.project.branch({ id: "bbbbbbbb-b", from: first.id, questionId: "q2", question: "And?" });
    await p.until("the end", () => p.view("bbbbbbbb-b").exchanges.at(-1)?.closed);
    await p.project.setPrivate("bbbbbbbb-b", true);
    await expect(go("remove", { box: conversation })).rejects.toThrow("hid from agents");
    await p.project.setPrivate("bbbbbbbb-b", false);
    expect(await go("remove", { box: conversation })).toContain("and 1 that branched from it");
    await go("restore", { box: "bbbbbbbb" });
    expect(p.map().conversations.filter((one) => one.tab === tab).map((one) => !!one.removed)).toEqual([false, false]);

    await expect(go("add", { kind: "link", text: "file:///etc/passwd" })).rejects.toThrow("not a web address");
    await p.project.close();
    p = await openProject(base);
    expect([box(link).outside, box("cccccccc").outside, box("eeeeeeee").outside]).toEqual(["added", "changed", undefined]);
  } finally {
    await p.project.close();
  }
});

test("the commands start Wanderful when it is not running, use it when it is, and never print the key", async () => {
  const home = join(base, "cli-home");
  mkdirSync(join(root, "deep"), { recursive: true });
  Bun.spawnSync(["git", "init", "-q"], { cwd: root });
  const run = async (args: string[], brief = "", cwd = join(root, "deep")) => {
    const one = Bun.spawn([process.execPath, join(import.meta.dir, "../src/main.ts"), ...args], { cwd, env: { ...process.env, WANDERFUL_HOME: home, WANDERFUL_PORT: "0" }, stdin: new Blob([brief]), stdout: "pipe", stderr: "pipe" });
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
    const listed = await run(["list"]);
    expect(listed.out).toContain(`  ${id}  Side\n`);
    expect((await run(["list", "--all"])).out).toBe(listed.out);
    // A folder that is no project does not become one.
    mkdirSync(join(base, "elsewhere"));
    expect((await run(["list"], "", join(base, "elsewhere"))).out).toStartWith("This folder has no canvases.");
    expect((await run(["list", "--all"])).out).toBe(listed.out);
    const tree = await run(["tree", id]);
    expect(tree.out).toContain('"Brief: Side"');
    expect((await run(["read", id, /brief (\w{8})/.exec(tree.out)![1]!])).out).toContain("Goal: learn");
    expect(await run(["changed", "nothing-here"])).toMatchObject({ code: 1, error: "There is no such canvas.\n" });
    for (const text of [made.out, listed.out, tree.out, readFileSync(join(home, "server.log"), "utf8")]) expect(text).not.toContain(secret);
    expect(statSync(join(home, "server.log")).mode & 0o077).toBe(0);
    const added = await run(["add", id, "--note", "-"], "# From outside\n\nOne");
    const note = /note (\w{8}) "From outside"/.exec(added.out)![1]!;
    const stamp = /Stamp: (\w+)/.exec((await run(["read", id, note])).out)![1]!;
    expect((await run(["update", id, note, "--note", "-", "--stamp", stamp], "# From outside\n\nTwo")).out).toStartWith("Updated note");
    expect(await run(["update", id, note, "--note", "-", "--stamp", stamp], "# Lost")).toMatchObject({ code: 1, out: "" });
    expect((await run(["read", id, note])).out).toContain("Two");
    writeFileSync(join(root, "deep", "data.csv"), "a,b\n1,2\n");
    expect((await run(["add", id, "--file", "data.csv"])).out).toMatch(/^Added file \w{8} "data.csv"/);
    expect((await run(["remove", id, note])).out).toContain("to the bin");
    expect((await run(["tree", id])).out).not.toContain(note);
    expect((await run(["restore", id, note])).out).toStartWith("Restored");
    expect((await run(["rename", id, "--name", "Beside"])).out).toBe("Renamed.\n");
    for (const wrong of [["add", id], ["add", id, "https://x.example", "--note", "-"], ["update", id, note, "--note", "-"], ["remove", id], ["connect", id, note], ["rename", id]]) expect(await run(wrong, "x")).toMatchObject({ code: 1, out: "" });
    // The project is the whole worktree, not the folder we were in.
    expect(existsSync(join(root, ".wanderful"))).toBe(true);
    // The same one was used all along.
    expect(JSON.parse(readFileSync(file, "utf8")).pid).toBe(pid);
  } finally {
    if (existsSync(file)) process.kill(JSON.parse(readFileSync(file, "utf8")).pid, "SIGTERM");
    await Bun.sleep(300);
  }
}, 60_000);
