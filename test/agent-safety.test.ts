import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_PINS } from "../src/pins.ts";
import { folders, openProject } from "./helpers.ts";

// Ways an agent got around the rules in a review.
let base: string, root: string, box: string, p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base, root } = folders());
  box = join(root, ".wanderful");
  p = await openProject(base);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const run = async (name: string, args: Record<string, unknown>) => {
  await p.do([name, args]);
  await p.ended();
  return p.last().parts.find((part) => part.type === "tool")!;
};
const put = (args: Record<string, unknown>) => run("canvas_put", args);
const item = (id: string) => p.map().items.find((one) => one.id === id)!;
const note = async (text: string) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text });
  return id;
};
const words = (path: string) => readFileSync(path, "utf8");
type Inside = { inLine(work: () => Promise<void>): Promise<void>; put(me: string, call: string, wanted: object, passed: object): Promise<unknown> };

test("a file of the project is not the agent's own because it put it on the canvas", async () => {
  writeFileSync(join(root, "AGENTS.md"), "The user's rules");
  const { box: made } = await put({ path: "AGENTS.md" });
  expect((await put({ id: made!.id, text: "agent words" })).state).toBe("refused");
  expect(words(join(root, "AGENTS.md"))).toBe("The user's rules");
});

test("a hidden file cannot be read under another spelling of its name", async () => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "file", name: "Shot at 10.00\u202fAM.txt", file: { ...p.project.addFile(new TextEncoder().encode("hidden words")), mime: "" } });
  await p.project.setPrivate(id, true);
  const seen = await run("read", { path: `.wanderful/${item(id).path!.replace("\u202f", " ")}` });
  expect([seen.state === "done", seen.output.includes("hidden words")]).toEqual([false, false]);
});

test("boxes from before the upgrade are followed and stay hidden", async () => {
  const [plan, secret] = [await note("Plan"), await note("Hidden words")];
  await p.project.setPrivate(secret, true);
  await p.project.close();
  const db = new Database(join(base, "home/projects/p/project.db"));
  db.exec("UPDATE box_file SET ino = NULL");
  db.close();
  p = await openProject(base);
  renameSync(join(box, "Plan.md"), join(box, "Other.md"));
  renameSync(join(box, "Hidden words.md"), join(box, "h.md"));
  expect((await run("grep", { pattern: "Hidden", path: ".wanderful" })).output).not.toContain("h.md");
  await p.project.checkFiles();
  expect(item(plan).path).toBe("Other.md");
});

test("words that the agent has not seen are not replaced: with write, in a long note, and in an empty one", async () => {
  await p.project.setMode(p.id, "edits");
  const own = (await put({ text: "# Own" })).box!.id;
  await p.project.editItem(own, "# Own\n\nthe user's", item(own).stamp);
  await run("write", { path: ".wanderful/Own.md", content: "agent" });
  expect(words(join(box, "Own.md"))).toBe("# Own\n\nthe user's");

  await p.project.editItem(own, `# Own\n\n${"x".repeat(40_000)} the user's`, item(own).stamp);
  await run("canvas_open", { id: own });
  expect((await put({ id: own, text: "short" })).state).toBe("refused"); // only a preview went with the question
  await run("canvas_open", { id: own, from: 30_000 });
  expect((await put({ id: own, text: "short" })).state).toBe("done");

  const theirs = await note(`# Theirs\n\n${"x".repeat(40_000)} the user's`);
  await run("canvas_open", { id: theirs });
  expect((await put({ id: theirs, text: "short" })).state).toBe("refused");
  await run("canvas_open", { id: theirs, from: 30_000 });
  await p.do(["canvas_put", { id: theirs, text: "short" }]);
  const { ask } = await p.asked();
  await p.project.decide(p.id, ask!.action, ask!.key, true, false);
  await p.ended();
  expect(item(theirs).text).toBe("short");
});

test("what the user does after the check, but before the change, counts", async () => {
  const inside = p.project as unknown as Inside;
  const user = {
    writes: (id: string) => p.project.editItem(id, "the user's", item(id).stamp),
    // Last: the news about a pin would come before the next command.
    pins: (id: string) => p.project.setPinned(id, true),
  };
  for (const [name, change] of Object.entries(user)) {
    const own = (await put({ text: `# Own ${name}` })).box!.id;
    const before = item(own).text;
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    const held = inside.inLine(() => gate);
    const first = change(own);
    // The check has let this through, and it waits behind the user's change.
    const agent = inside.put(p.id, `call ${name}`, { id: own, text: "agent" }, { before, after: "agent", asked: false, whole: true }).then(() => "changed", (error) => error.message);
    release();
    await Promise.all([held, first]);
    expect(await agent).toContain("nothing was done");
    expect(item(own).text).toBe(name === "pins" ? before : "the user's");
  }
});

test("a question about a box is still there after a restart", async () => {
  const id = await note("The user's plan");
  await run("canvas_open", { id });
  await p.do(["canvas_put", { id, text: "changed" }]);
  await p.asked();
  await p.project.close();
  p = await openProject(base);
  const { ask } = await p.asked();
  await p.project.decide(p.id, ask!.action, ask!.key, true, false);
  await p.ended();
  expect(item(id).text).toBe("changed");
});

test("a file gets a box also in a large project, once", async () => {
  mkdirSync(join(root, "a"));
  mkdirSync(join(root, "dist"));
  for (let at = 0; at < 600; at++) writeFileSync(join(root, `a/${at}.txt`), `${at}`);
  writeFileSync(join(root, "dist/chart.csv"), "a,b");
  const { box: made } = await put({ path: "dist/chart.csv" });
  expect(made?.title).toBe("chart.csv");
  await p.project.removeItem(made!.id, true);
  expect((await put({ path: "dist/chart.csv" })).state).toBe("done");
  await expect(p.project.removeItem(made!.id, false)).rejects.toThrow("Another box");
  for (const path of [".wanderful/.gitignore", ".git/config"]) expect((await put({ path })).state).not.toBe("done");
});

test("a pinned conversation is told also when there are very many boxes, and nothing hidden is suggested", async () => {
  await p.ask("Heat pumps");
  await p.ended();
  await p.project.setPinned(p.id, true);
  for (let at = 0; at < MAX_PINS; at++) await p.project.addItem({ id: `${at}`.padStart(8, "0"), kind: "note", text: `Note ${at}`, pin: true });
  await p.project.branch({ id: "other", questionId: "q", question: "New" });
  const first = await p.until("the answer", () => p.map().exchanges.find((one) => one.id === "q" && one.closed));
  expect(first.told?.map((one) => one.title)).toContain("Heat pumps");
  await p.project.setPrivate(p.id, true);
  await p.ask("Hello"); // takes the news about the pins
  await p.ended();
  expect(item((await put({ text: "# Quiet", suggest_pin: true })).box!.id).suggested).toBe(false);
});

test("a file that agents follow is changed only with a yes, also through a link with its name and with edits allowed", async () => {
  writeFileSync(join(root, "guide.md"), "the user's");
  symlinkSync("guide.md", join(root, "CLAUDE.md"));
  await p.project.setMode(p.id, "edits");
  expect((await run("write", { path: "plain.md", content: "agent" })).state).toBe("done");
  for (const path of ["CLAUDE.md", "AGENTS.md"]) {
    await p.do(["write", { path, content: "agent" }]);
    const { ask } = await p.asked();
    expect(ask!.canAllowAll).toBe(false);
    await p.project.decide(p.id, ask!.action, ask!.key, false, false);
    await p.ended();
  }
  expect(words(join(root, "guide.md"))).toBe("the user's");
});
