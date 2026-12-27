import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { confined } from "../src/tools/sandbox.ts";
import { Project } from "../src/runs.ts";
import { folders, openProject } from "./helpers.ts";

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
type Tool = { state: string; output: string; box?: { id: string; title: string }; ask?: { reason: string; canAllowAll: boolean; action: string; key: string }; change?: unknown };
const tools = () => p.last().parts.filter((part) => part.type === "tool") as Tool[];
const put = async (args: Record<string, unknown>) => (await p.do(["canvas_put", args]), await p.ended(), tools()[0]!);
const items = () => p.map().items;
const item = (id: string) => items().find((one) => one.id === id)!;
const mine = async (text: string, pin = false) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text, pin });
  return id;
};

test("an agent makes a document, a link and a box for a file, without a question", async () => {
  const made = await put({ text: "# Pond plan\n\nDig first." });
  expect([made.state, made.box?.title]).toEqual(["done", "Pond plan"]);
  expect(item(made.box!.id)).toMatchObject({ kind: "note", madeBy: p.last().id, pinned: false, suggested: false });
  expect(readFileSync(join(box, "Pond plan.md"), "utf8")).toBe("# Pond plan\n\nDig first.");
  expect((await put({ link: "https://example.com/a" })).box?.title).toBe("example.com/a");
  writeFileSync(join(root, "data.csv"), "a,b");
  const file = await put({ path: "data.csv", suggest_pin: true });
  expect(item(file.box!.id)).toMatchObject({ kind: "file", path: "data.csv", suggested: true });
  expect(existsSync(join(box, "files"))).toBe(false);
  expect((await put({ path: "./data.csv" })).box?.id).toBe(file.box!.id);
  await p.project.setPinned(file.box!.id, false);
  expect(item(file.box!.id).suggested).toBe(false);
});

test("an agent makes a page, which stays a file of its own and says how wide it is", async () => {
  const html = '<!doctype html><meta name="viewport" content="width=390, initial-scale=1"><h1>Calm</h1>';
  const made = await put({ page: { name: "Calm: one thing at a time", html } });
  expect(made.state).toBe("done");
  const page = item(made.box!.id);
  expect(page).toMatchObject({ kind: "file", text: "390", gives: "all", madeBy: p.last().id, file: { mime: "text/html" } });
  expect(page.title).toEndWith(".html");
  expect(readFileSync(join(box, page.path!), "utf8")).toBe(html);
  expect(item((await put({ page: { name: "Dense", html: "<h1>Dense</h1>" } })).box!.id).text).toBe("");
  for (const bad of [{ page: { name: "Empty", html: " " } }, { page: { name: "Both", html }, text: "x" }]) expect(["failed", "refused"]).toContain((await put(bad)).state);
});

test("what is not in the project, or is not one thing, is not made", async () => {
  writeFileSync(join(base, "far.txt"), "far");
  writeFileSync(join(root, ".env"), "KEY=1");
  for (const bad of [{ path: "../far.txt" }, { path: join(base, "far.txt") }, { path: ".env" }, { path: "gone.txt" }, {}, { text: "a", link: "https://a.example" }, { link: "javascript:alert(1)" }]) expect([bad, ["failed", "refused"].includes((await put(bad)).state)]).toEqual([bad, true]);
  expect(items().length).toBe(0);
});

test("an agent changes its own box freely, but never over words it has not seen", async () => {
  const id = (await put({ text: "# Plan\n\none" })).box!.id;
  expect((await put({ id: id.slice(0, 8), text: "# Plan\n\ntwo" })).state).toBe("done");
  expect(item(id).text).toBe("# Plan\n\ntwo");
  await p.project.editItem(id, "# Plan\n\nthe user's words", item(id).stamp);
  const inside = p.project as unknown as { boxChange(me: string, wanted: object): Promise<{ refuse?: string }> };
  expect((await inside.boxChange(p.id, { id, text: "# Plan\n\nthree" })).refuse).toContain("not the text you last saw");
  // The next question tells it.
  const before = item(id).version;
  expect((await put({ id, text: "# Plan\n\nthree" })).state).toBe("done");
  expect(item(id).version).toBeGreaterThan(before);
});

test("a pinned box, and one that somebody else made, is changed only after a question, in every mode", async () => {
  const theirs = await mine("The user's plan");
  const own = (await put({ text: "# Own" })).box!.id;
  await p.project.setPinned(own, true);
  await p.project.setMode(p.id, "auto");
  await p.ask("Hello"); // takes the news about the pin, so the next ones are only the calls
  await p.ended();
  for (const id of [theirs, own]) {
    await p.do(["canvas_open", { id }]);
    await p.ended();
    await p.do(["canvas_put", { id, text: "changed" }]);
    const { ask, change } = await p.asked();
    expect([ask!.canAllowAll, change]).toEqual([false, [{ before: item(id).text, after: "changed" }]]);
    await p.project.decide(p.id, ask!.action, ask!.key, id === theirs, false);
    await p.ended();
  }
  expect([item(theirs).text, item(own).text]).toEqual(["changed", "# Own"]);
});

test("the ordinary tools follow the same rule for the files of boxes", async () => {
  await mine("Plan");
  const own = (await put({ text: "# Own" })).box!.id;
  await p.project.setMode(p.id, "edits");
  // Notes have one way in, which knows what the agent has read and what the user wrote meanwhile.
  for (const name of ["Plan", "Own"]) {
    await p.do(["write", { path: `.wanderful/${name}.md`, content: "taken over" }]);
    await p.ended();
    expect([tools()[0]!.state, tools()[0]!.output.includes("canvas_put")]).toEqual(["refused", true]);
  }
  expect([readFileSync(join(box, "Plan.md"), "utf8"), item(own).text]).toEqual(["Plan", "# Own"]);
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "file", name: "data.csv", file: { ...p.project.addFile(new TextEncoder().encode("a,b")), mime: "" } });
  await p.do(["write", { path: `.wanderful/${item(id).path}`, content: "taken over" }]);
  const { ask } = await p.asked();
  expect([ask!.reason, ask!.canAllowAll]).toEqual(["Change “data.csv” on the canvas", false]);
  await p.project.decide(p.id, ask!.action, ask!.key, false, false);
  await p.ended();
});

test.if(process.platform === "darwin")("a command that Auto lets through cannot change a box", async () => {
  await mine("Plan");
  const run = (command: string) => Bun.spawnSync(["/bin/bash", "-c", confined(root, command, [], undefined, [join(box, "Plan.md")])!], { cwd: root }).exitCode;
  for (const command of ["echo x > .wanderful/Plan.md", "rm .wanderful/Plan.md", "mv .wanderful w", "sed -i '' s/P/x/ .wanderful/Plan.md"]) expect([command, run(command) === 0]).toEqual([command, false]);
  expect([run("cat .wanderful/Plan.md"), run("echo x > other.txt")]).toEqual([0, 0]);
  expect(readFileSync(join(box, "Plan.md"), "utf8")).toBe("Plan");
});

test("what a hidden conversation makes is hidden, and its own agent can still read it", async () => {
  await p.project.setPrivate(p.id, true);
  const id = (await put({ text: "# Secret plan" })).box!.id;
  expect(item(id).private).toBe(true);
  await p.do(["canvas_open", { id }]);
  await p.ended();
  expect(tools()[0]!.state).toBe("done");
});

test("boxes made by agents are the same after a restart", async () => {
  const id = (await put({ text: "# Plan", suggest_pin: true })).box!.id;
  const before = item(id);
  await p.project.close();
  p = await openProject(base);
  expect(item(id)).toEqual(before);
  expect(readdirSync(box).filter((name) => name.startsWith("Plan"))).toEqual(["Plan.md"]);
});

const remove = async (...ids: string[]) => (await p.do(["canvas_remove", { ids }]), tools()[0]!);
test("an agent takes its own boxes off the canvas without a question, and they can be restored", async () => {
  const [one, two] = [(await put({ text: "# One" })).box!.id, (await put({ link: "https://example.com/two" })).box!.id];
  await remove(one.slice(0, 8), two);
  await p.ended();
  expect(tools()[0]).toMatchObject({ state: "done", output: expect.stringContaining('"One"') });
  expect([item(one).removed, item(two).removed, existsSync(join(box, "One.md"))]).toEqual([true, true, false]);
  await p.project.removeItem(one, false);
  expect(readFileSync(join(box, "One.md"), "utf8")).toBe("# One");
});

test("for a box of the user's it asks once with all names, and a no leaves everything", async () => {
  const [own, theirs] = [(await put({ text: "# Own" })).box!.id, await mine("# Theirs")];
  for (const yes of [false, true]) {
    await remove(own, theirs);
    await p.until("the question", () => tools()[0]?.ask);
    expect(tools()[0]).toMatchObject({ ask: { reason: "Put 2 boxes in the bin", canAllowAll: false }, change: [{ after: "Own\nTheirs" }] });
    await p.project.decide(p.id, tools()[0]!.ask!.action, tools()[0]!.ask!.key, yes, false);
    await p.ended();
    expect([item(own).removed, item(theirs).removed]).toEqual([yes, yes]);
  }
});

test("what is locked, hidden, unknown or on no canvas is not removed, and nothing beside it either", async () => {
  const own = (await put({ text: "# Own" })).box!.id;
  const [secret, locked] = [await mine("# Secret"), await mine("# Locked")];
  await p.project.setPrivate(secret, true);
  await p.project.setLayout([{ id: locked, x: 0, y: 0, w: 300, h: 200, locked: true } as never], "test");
  for (const bad of [secret, locked, "ffff0000", "", p.id]) {
    await remove(own, bad);
    await p.ended();
    expect([bad, tools()[0]!.state === "done", item(own).removed]).toEqual([bad, false, false]);
  }
  expect(tools()[0]!.output).not.toContain("Secret");
});

test("fields that a model filled with nothing do not count", async () => {
  const blank = { text: "", path: "", id: "", replace: [], pictures: [], page: { name: "", html: "" }, file: { name: "", text: "" }, suggest_pin: false };
  expect(await put({ ...blank, link: "https://example.com/a" })).toMatchObject({ state: "done", box: { title: "example.com/a" } });
  expect((await put(blank)).state).toBe("failed");
});

test("a link to a site that a plugin knows is read by that plugin alone, and all others wait", async () => {
  const [reader, known] = [Project.reader, Project.known];
  const asked: unknown[] = [];
  await p.project.close();
  Project.known = (address) => address.startsWith("https://books.example/");
  Project.reader = async (address, only) => { asked.push([address, only]); return { title: "Dune", text: "# Dune", card: { title: "Dune", facts: [], links: [] } }; };
  p = await openProject(base);
  try {
    const book = await put({ link: "https://books.example/1" });
    expect(book.output).toContain("makes a card");
    await p.until("the card", () => item(book.box!.id).card);
    expect((await put({ link: "https://other.example/?q=words" })).output).toContain("nothing was read");
    expect(asked).toEqual([["https://books.example/1", true]]);
  } finally {
    [Project.reader, Project.known] = [reader, known];
  }
});

test("an agent makes a canvas for each part, and fills, changes and clears them from where it is", async () => {
  const here = p.map().tabs[0]!.id;
  const doc = await mine("# Doc\n\n## Soil\nclay\n\n## Water\npond");
  await p.do(["canvas_new", { names: ["Soil", "  Water\nand rain "] }]);
  await p.ended();
  expect(tools()[0]!.state).toBe("done");
  const [, soil, water] = p.map().tabs;
  expect([soil!.name, water!.name, p.map().tabs.length]).toEqual(["Soil", "Water and rain", 3]);
  expect(tools()[0]!.output).toBe(`Made 2 canvases: ${soil!.id.slice(0, 8)} "Soil", ${water!.id.slice(0, 8)} "Water and rain".`);

  const made = (await put({ text: "# Clay\n\nheavy", canvas: soil!.id.slice(0, 8) })).box!.id;
  expect([item(made).tab, item(made).madeBy, item(doc).tab]).toEqual([soil!.id, p.last().id, here]);
  expect((await put({ id: made, replace: [{ old: "heavy", new: "wet" }] })).state).toBe("done");
  expect([item(made).text, item(made).tab]).toEqual(["# Clay\n\nwet", soil!.id]);
  // Moving is not a change of the words.
  expect((await put({ id: made, text: "# Clay", canvas: water!.id })).output).toContain("use canvas_move");
  expect((await put({ text: "# Lost", canvas: "ffffffff" })).state).toBe("failed");
  expect(items().some((one) => one.title === "Lost")).toBe(false);

  await remove(made);
  await p.ended();
  expect([tools()[0]!.state, item(made).removed]).toEqual(["done", true]);
  // What the user put there is only removed with their yes, and they are told where it is.
  const theirs = crypto.randomUUID();
  await p.project.addItem({ id: theirs, tab: water!.id, kind: "note", text: "# Theirs" });
  await remove(theirs);
  await p.until("the question", () => tools()[0]?.ask);
  expect(tools()[0]!.change).toEqual([{ after: "Theirs · on the canvas “Water and rain”" }]);
  await p.project.decide(p.id, tools()[0]!.ask!.action, tools()[0]!.ask!.key, false, false);
  await p.ended();
  expect(item(theirs).removed).toBe(false);
});

test("canvases without a name, or on one that was removed, are not made", async () => {
  for (const names of [[], ["Good", " "], Array(31).fill("x")]) {
    await p.do(["canvas_new", { names }]);
    await p.ended();
    expect([tools()[0]!.state, p.map().tabs.length]).toEqual(["failed", 1]);
  }
  await p.do(["canvas_new", { names: ["Gone"] }]);
  await p.ended();
  const gone = p.map().tabs[1]!.id;
  await p.project.removeTab(gone, true);
  const late = await put({ text: "# Late", canvas: gone });
  expect([late.state, late.output.includes("was removed")]).toEqual(["failed", true]);
});
