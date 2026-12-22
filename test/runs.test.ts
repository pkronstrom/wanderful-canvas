import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { UserError } from "../src/runs.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string;
let open: Awaited<ReturnType<typeof openProject>>[] = [];
const start = async (speed?: number) => {
  const app = await openProject(base, speed);
  open.push(app);
  return app;
};
const oldHome = process.env.WANDERFUL_HOME;
beforeEach(() => void ({ base, root } = folders()));
afterEach(async () => {
  for (const app of open) await app.project.close();
  open = [];
  rmSync(base, { recursive: true, force: true });
});
afterAll(() => {
  if (oldHome === undefined) delete process.env.WANDERFUL_HOME;
  else process.env.WANDERFUL_HOME = oldHome;
});

test("ask, stream, ask again, and find it all after reopening", async () => {
  let app = await start(300);
  await app.ask("LONG one");
  const partial = await app.until("a partial answer", () => app.last().state === "running" && app.answer());
  expect(partial).not.toContain("END");
  expect((await app.ended()).state).toBe("finished");
  expect(app.answer()).toContain("END");
  await app.ask("two");
  await app.ended();
  expect(app.answer()).toBe("Seen: LONG one | two");
  expect(app.last().tokens!.output).toBeGreaterThan(0);
  const before = app.view().exchanges;
  await app.project.close();
  open = [];
  app = await start();
  expect(app.view().exchanges).toEqual(before);
  await app.ask("three");
  await app.ended();
  expect(app.answer()).toBe("Seen: LONG one | two | three");
  expect(app.problems).toEqual([]);
});

test("questions wait their turn, in order, and sending one twice is harmless", async () => {
  const app = await start(400);
  const id = crypto.randomUUID();
  await Promise.all([app.ask("LONG"), app.project.ask(app.id, id, "b"), app.project.ask(app.id, id, "b"), app.ask("c")]);
  expect(app.view().exchanges.map((item) => item.state)).toEqual(["running", "queued", "queued"]);
  await app.until("all done", () => app.view().exchanges.every((item) => item.state === "finished"));
  expect(app.view().exchanges.map((item) => item.question)).toEqual(["LONG", "b", "c"]);
  expect(app.answer()).toBe("Seen: LONG | b | c");
  // Each answer stays with its own question.
  expect(app.view().exchanges[1]!.parts).toEqual([{ type: "text", text: "Seen: LONG | b" }]);
});

test("reading inside the project needs no approval, secrets and outside do", async () => {
  writeFileSync(join(root, "a.txt"), "plum");
  writeFileSync(join(root, ".env"), "KEY=1");
  writeFileSync(join(base, "outside.txt"), "far");
  symlinkSync(join(base, "outside.txt"), join(root, "link.txt"));
  const app = await start();
  await app.do(["read", { path: "a.txt" }]);
  await app.ended();
  expect(app.tools()[0]).toMatchObject({ state: "done", output: "plum" });
  for (const [path, reason] of [[".env", "secrets"], ["link.txt", "outside"], ["../outside.txt", "outside"]] as const) {
    await app.do(["read", { path }]);
    const { ask } = await app.asked();
    expect(ask!.reason).toContain(reason);
    expect(ask!.canAllowAll).toBe(false);
    await app.project.decide(app.id, ask!.action, ask!.key, false, false);
    await app.ended();
    expect(app.tools()[0]!.state).toBe("refused");
    expect(JSON.stringify(app.last())).not.toContain("KEY=1");
  }
  await app.do(["read", { path: ".env" }]);
  const { ask } = await app.asked();
  await app.project.decide(app.id, ask!.action, ask!.key, true, false);
  await app.ended();
  expect(app.tools()[0]).toMatchObject({ state: "done", output: "KEY=1" });
  await app.do(["read", { path: join(process.env.WANDERFUL_HOME!, "app.db") }]);
  await app.ended();
  expect(app.tools()[0]!.state).toBe("refused");
});

test("a folder outside the project is searched after a yes, which holds for that folder and conversation only", async () => {
  const far = join(base, "Notes");
  mkdirSync(join(far, "Deep"), { recursive: true });
  mkdirSync(join(base, "Notes two"));
  writeFileSync(join(far, "Idea - pond.md"), "plum pond");
  writeFileSync(join(far, "Deep", "Idea - shed.md"), "shed");
  writeFileSync(join(far, ".env"), "KEY=plum");
  writeFileSync(join(base, "Notes two", "Idea.md"), "other");
  symlinkSync(join(base, "Notes two", "Idea.md"), join(far, "Idea link.md"));
  const app = await start();
  const run = async (name: string, args: Record<string, unknown>, yes?: boolean) => {
    await app.do([name, args]);
    if (yes !== undefined) {
      const { ask, subject } = await app.asked();
      expect([ask!.canAllowAll, subject]).toEqual([false, String(args.path)]);
      await app.project.decide(app.id, ask!.action, ask!.key, yes, false);
    }
    await app.ended();
    return app.tools()[0]!;
  };
  expect((await run("find", { glob: "*Idea*.md", path: far }, false)).state).toBe("refused");
  const found = await run("find", { glob: "*Idea*.md", path: far }, true);
  expect(found.output.split("\n").slice(0, 2)).toEqual([join(far, "Deep", "Idea - shed.md"), join(far, "Idea - pond.md")]);
  expect(found.output).not.toContain("Idea link");
  // No more questions there.
  expect((await run("read", { path: join(far, "Idea - pond.md") })).output).toBe("plum pond");
  const hits = (await run("grep", { pattern: "plum", path: join(far) })).output;
  expect(hits).toContain(`${join(far, "Idea - pond.md")}:1:plum pond`);
  expect(hits).not.toContain("KEY=");
  // Still a question: secrets in it, where a link leads, the folder beside it, and changing anything.
  await run("read", { path: join(far, ".env") }, false);
  await run("find", { path: join(base, "Notes two") }, false);
  await run("write", { path: join(far, "new.md"), content: "x" }, false);
  for (const path of ["/", homedir(), join(homedir(), ".ssh"), join(base, "gone"), process.env.WANDERFUL_HOME!]) expect([path, (await run("find", { path })).state]).toEqual([path, "refused"]);
});

test("a refused command never runs, an approved one does, and a yes fits only its own question", async () => {
  const app = await start();
  await app.do(["bash", { command: "touch no.txt" }]);
  const first = (await app.asked()).ask!;
  await expect(app.project.decide(app.id, first.action, "other", true, false)).rejects.toThrow(UserError);
  await expect(app.project.decide(app.id, first.action, first.key, true, true)).rejects.toThrow("only be allowed once");
  await app.project.decide(app.id, first.action, first.key, false, false);
  await app.ended();
  expect(existsSync(join(root, "no.txt"))).toBe(false);
  await app.do(["bash", { command: "touch yes.txt; echo made" }]);
  const second = (await app.asked()).ask!;
  await expect(app.project.decide(app.id, first.action, first.key, true, false)).rejects.toThrow(UserError);
  await app.project.decide(app.id, second.action, second.key, true, false);
  await app.ended();
  expect(existsSync(join(root, "yes.txt"))).toBe(true);
  expect(app.tools()[0]).toMatchObject({ state: "done", output: "made\n" });
});

test("file changes: once, for the conversation, and never for risky places", async () => {
  mkdirSync(join(root, ".git/hooks"), { recursive: true });
  const app = await start();
  await app.do(["write", { path: "sub/new.txt", content: "one" }]);
  const { ask, change } = await app.asked();
  expect(change).toEqual([{ after: "one" }]);
  await app.project.decide(app.id, ask!.action, ask!.key, true, true);
  await app.ended();
  expect(readFileSync(join(root, "sub/new.txt"), "utf8")).toBe("one");
  expect(app.view().conversation.mode).toBe("edits");
  await app.do(["edit", { path: "sub/new.txt", edits: [{ oldText: "one", newText: "two" }] }]);
  await app.ended();
  expect(readFileSync(join(root, "sub/new.txt"), "utf8")).toBe("two");
  for (const path of [".git/hooks/pre-commit", ".env", "../out.txt"]) {
    await app.do(["write", { path, content: "x" }]);
    const { ask } = await app.asked();
    expect(ask!.canAllowAll).toBe(false);
    await app.project.decide(app.id, ask!.action, ask!.key, false, false);
    await app.ended();
    expect(existsSync(join(root, path))).toBe(false);
  }
});

test("a file that changed after the question is not overwritten", async () => {
  writeFileSync(join(root, "a.txt"), "old");
  const app = await start();
  await app.do(["write", { path: "a.txt", content: "agent" }]);
  const { ask } = await app.asked();
  writeFileSync(join(root, "a.txt"), "mine");
  await app.project.decide(app.id, ask!.action, ask!.key, true, false);
  await app.ended();
  expect(readFileSync(join(root, "a.txt"), "utf8")).toBe("mine");
  expect(app.tools()[0]).toMatchObject({ state: "refused" });
});

test("a link that is pointed elsewhere after the yes is not followed", async () => {
  writeFileSync(join(base, "one.txt"), "one");
  writeFileSync(join(base, "two.txt"), "two");
  symlinkSync(join(base, "one.txt"), join(root, "link.txt"));
  const app = await start();
  await app.do(["read", { path: "link.txt" }]);
  const { ask } = await app.asked();
  rmSync(join(root, "link.txt"));
  symlinkSync(join(base, "two.txt"), join(root, "link.txt"));
  await app.project.decide(app.id, ask!.action, ask!.key, true, false);
  await app.ended();
  expect(app.tools()[0]!.state).toBe("refused");
  expect(app.tools()[0]!.output).not.toContain("two\n");
});

test("two commands in one answer run one after the other", async () => {
  const app = await start();
  await app.do(
    ["bash", { command: "echo s1 >> o; sleep 0.3; echo e1 >> o" }],
    ["bash", { command: "echo s2 >> o; echo e2 >> o" }],
  );
  for (let n = 0; n < 2; n++) {
    const { ask } = await app.asked();
    await app.project.decide(app.id, ask!.action, ask!.key, true, false);
    await app.until("the next step", () => !app.tools().some((tool) => tool.ask?.action === ask!.action));
  }
  await app.ended();
  expect(readFileSync(join(root, "o"), "utf8").trim().split("\n")).toEqual(["s1", "e1", "s2", "e2"]);
});

test("stop ends the command, keeps what was said, and takes back waiting questions", async () => {
  const app = await start();
  await app.do(["bash", { command: "echo x > stop.txt; sleep 1; echo y >> stop.txt" }]);
  const { ask } = await app.asked();
  await app.project.decide(app.id, ask!.action, ask!.key, true, false);
  await app.until("the command", () => existsSync(join(root, "stop.txt")));
  await app.ask("next");
  await app.project.stop(app.id);
  await app.until("both ended", () => app.view().exchanges.every((item) => item.state === "stopped"));
  await Bun.sleep(1100);
  expect(readFileSync(join(root, "stop.txt"), "utf8")).toBe("x\n");
  expect(app.view().exchanges[0]!.parts[0]).toEqual({ type: "text", text: "Let me do that." });
  expect(app.last()).toMatchObject({ error: "Not sent.", parts: [] });
  await app.ask("after");
  await app.ended();
  expect(app.answer()).toEndWith("| after");
});

test("a failed answer can be tried again, or left behind", async () => {
  const app = await start();
  await app.ask("FAIL");
  expect(await app.ended()).toMatchObject({ state: "failed", error: "invalid_api_key" });
  await app.project.again(app.id);
  await app.until("the second try", () => app.last().state === "failed");
  expect(app.view().exchanges.length).toBe(1);
  await app.ask("other");
  await app.ended();
  expect(app.last().state).toBe("finished");
  await expect(app.project.again(app.id)).rejects.toThrow("nothing to try again");
});

test("a changed AGENTS.md is noticed and used only when asked", async () => {
  writeFileSync(join(root, "AGENTS.md"), "Say plum.");
  let app = await start();
  expect(app.view().conversation.instructionsChanged).toBe(false);
  await app.project.close();
  open = [];
  writeFileSync(join(root, "AGENTS.md"), "Say fig.");
  app = await start();
  expect(app.view().conversation.instructionsChanged).toBe(true);
  await app.project.useNewInstructions(app.id);
  expect(app.view().conversation.instructionsChanged).toBe(false);
});

test("the database is backed up before a new engine version opens it", async () => {
  const app = await start();
  await app.ask("one");
  await app.ended();
  await app.project.close();
  open = [];
  const { Database } = await import("bun:sqlite");
  const file = join(base, "home/projects/p/project.db");
  const db = new Database(file);
  db.run("UPDATE meta SET value = '1.0.0' WHERE key = 'engine'");
  db.close();
  await start();
  const backups = readdirSync(join(base, "home/projects/p/backups"));
  expect(backups.length).toBe(1);
  const copy = new Database(join(base, "home/projects/p/backups", backups[0]!), { readonly: true });
  expect(copy.query("SELECT question FROM exchange").all()).toEqual([{ question: "one" }]);
  copy.close();
});
