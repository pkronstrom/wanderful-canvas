import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lowered, transcriptOf, withoutKeys } from "../src/canvas/transcript.ts";
import type { Exchange, NewItem, Part } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string, p: Awaited<ReturnType<typeof openProject>>;
const open = async (place: "expanded" | "contained" = "expanded") => { p = await openProject(base, undefined, undefined, place); };
beforeEach(async () => {
  ({ base, root } = folders());
  await open();
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const RESEARCH = "aaaaaaaa-research";
const DIR = "conversations";
const read = (path: string) => readFileSync(join(root, path), "utf8");
const names = (dir = DIR) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).sort() : []);
const write = () => p.project.writeConversations();
const note = async (text: string, more: Partial<NewItem> = {}) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text, ...more });
  return id;
};
const done = (id: string) => p.until("the end", () => p.view(id).exchanges.at(-1)?.closed && p.view(id).exchanges.at(-1)!);
const ask = async (question: string, items: string[] = [], id = p.id) => {
  await p.project.ask(id, crypto.randomUUID(), question, items);
  const last = await done(id);
  await write();
  return last;
};
const tool = (name: string, subject: string, more: Partial<Extract<Part, { type: "tool" }>> = {}): Part => ({ type: "tool", id: "t", name, subject, state: "done", output: "RESULT", ...more });
const exchange = (question: string, parts: Part[], more: Partial<Exchange> = {}): Exchange => ({ id: "e", conversationId: "c", number: 1, question, state: "finished", parts, createdAt: 0, closed: true, sent: true, ...more });
const text = (text: string): Part => ({ type: "text", text });

test("headings say who said what, and those inside go below them", () => {
  const long = `# Look\nat ${"this ".repeat(30)}`;
  const made = transcriptOf("Eras", [exchange("Why?", [text("# Because\n\n## Of this\n\n```\n# not a heading\n```")]), exchange(long, [])]);
  expect(made).toStartWith("# Eras\n\n## User: Why?\n\n### Agent\n\n#### Because\n\n##### Of this\n\n```\n# not a heading\n```\n\n## User: Look at this");
  expect(made).toContain("…\n\n> #### Look\n> at this");
  expect(made).toEndWith("### Agent\n\n(No answer)\n");
  expect(lowered("Title\n===\n\nSub\n---\n\n- a\n\n---\n\n###### Deep", 4)).toBe("#### Title\n\n##### Sub\n\n- a\n\n---\n\n###### Deep");
  expect(lowered("no #heading\n#tag", 4)).toBe("no #heading\n#tag");
});

test("steps are one line each, without results, thinking or keys", () => {
  const made = transcriptOf("x", [exchange("q", [
    { type: "thinking", text: "SECRET THOUGHT" },
    tool("web_search", "eras *and* risk"), text("First."), tool("bash", "curl -H 'Authorization: Bearer abcdefghijkl' x\nls", { state: "failed" }), tool("write", "a.txt", { state: "refused", change: [{ after: "CONTENT" }] }),
    tool("bash", `echo ${"long ".repeat(80)}`), tool("canvas_open", "1234", { box: { id: "b", title: "Plan" } }), text("Last."),
  ])]);
  expect(made).toContain("### Agent\n\n> [!info]- 5 steps\n> - Searched the web: eras \\*and\\* risk\n> - Ran `curl -H 'Authorization: Bearer •••' x ls` · failed\n> - Wrote `a.txt` · refused\n> - Ran `echo long");
  expect(made).toContain("> - Read Plan\n\nFirst.\n\nLast.\n");
  for (const not of ["RESULT", "THOUGHT", "CONTENT", "abcdefghijkl"]) expect(made).not.toContain(not);
  for (const line of made.split("\n")) expect(line.length).toBeLessThan(230);
});

test("what looks like a key is taken out, and other words stay", () => {
  for (const [from, to] of [
    ["OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuv node x", "OPENAI_API_KEY=••• node x"],
    ["git clone https://me:hunter2@example.com/x", "git clone https://me:•••@example.com/x"],
    ["curl 'https://x.example/?api_key=12345&q=1'", "curl 'https://x.example/?api_key=•••&q=1'"],
    ["mysql --password hunter2 -u root", "mysql --password ••• -u root"],
    ["curl -u me:hunter2 x", "curl -u me:••• x"],
    ["echo ghp_abcdefghijklmnopqrstuvwxyz0123456789", "echo •••"],
    ["echo aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0dF", "echo •••"],
  ] as const) expect(withoutKeys(from)).toBe(to);
  for (const same of ["git show 6bd6b1b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6", "bun test test/a-very-long-file-name-that-goes-on.test.ts", "ls 0b0e7a52-6c1f-4e0e-9d6b-6a4d5f1f2a3b", "grep -rn token src"]) expect(withoutKeys(same)).toBe(same);
});

test("the model is named where it changes, and not at all when it never did", () => {
  const by = (modelId: string, thinking: "high" | "off" = "off") => ({ model: { provider: "p", modelId, thinking } });
  const heads = (list: Exchange[], now?: { provider: string; modelId: string }) => transcriptOf("x", list, undefined, now).split("\n").filter((line) => line.startsWith("### "));
  expect(heads([exchange("a", [], by("one")), exchange("b", [], by("one"))], { provider: "p", modelId: "one" })).toEqual(["### Agent", "### Agent"]);
  expect(heads([exchange("old", []), exchange("a", [], by("one")), exchange("b", [], by("one")), exchange("c", [], by("one", "high"))])).toEqual(["### Agent", "### Agent · one", "### Agent", "### Agent · one, high"]);
  expect(heads([exchange("a", [], by("one"))], { provider: "p", modelId: "two" })).toEqual(["### Agent · one"]);
});

test("a conversation is a file in its tab's folder, brought up to date after each answer", async () => {
  await p.project.addTab(RESEARCH, "Research");
  const chat = await p.project.conversation(p.fake.model, RESEARCH);
  await write();
  expect(names("Research/conversations")).toEqual([]);
  const box = await note("Risk: and eras", { tab: RESEARCH });
  const first = await ask("Which plants?", [box], chat);
  expect(first.model).toMatchObject({ provider: p.fake.model.provider, modelId: p.fake.model.modelId });
  const path = "Research/conversations/Which plants.md";
  const made = read(path);
  expect(made).toStartWith("---\ntype: conversation\ncanvas: project\ntab: Research\n");
  expect(made).toMatch(/\nmode: ask first\ncreated: \d{4}-\d\d-\d\d\nupdated: \d{4}-\d\d-\d\d\n---\n<!-- Made by Wanderful/);
  expect(made).toContain("# Which plants?\n\n## User: Which plants?\n\nGiven: [[Risk and eras|Risk: and eras]]\n\n### Agent\n\n");
  await ask("And trees?", [], chat);
  expect(read(path)).toContain("## User: And trees?");
  await p.project.rename(chat, "Garden");
  await p.project.renameTab(RESEARCH, "Ideas");
  await write();
  expect([names("Ideas/conversations"), existsSync(join(root, "Research"))]).toEqual([["Garden.md"], false]);
  await p.project.close();
  await open();
  await write();
  expect([names("Ideas/conversations"), p.map().items.length, p.project.others()]).toEqual([["Garden.md"], 1, []]);
  expect(p.view(chat).exchanges[0]!.model).toEqual(first.model);
});

test("what an answer made is named, and a branch says where it came from", async () => {
  const first = await ask(`DO ${JSON.stringify([["canvas_put", { text: "# Eras" }]])}`);
  await p.project.rename(p.id, "Start");
  await p.project.branch({ id: "bbbbbbbb-b", from: first.id, questionId: "q", question: "Deeper" });
  await done("bbbbbbbb-b");
  await write();
  expect(read(`${DIR}/Start.md`)).toMatch(/> - Put on the canvas: .*Eras.*\n[^]*\nMade: \[\[Eras\]\]\n/);
  expect(read(`${DIR}/Deeper.md`)).toContain('\nbranched_from: "[[Start]]"\n');
  await p.project.setPrivate(p.id, true);
  expect([names(), read(`${DIR}/Deeper.md`).includes("Start")]).toEqual([["Deeper.md"], false]);
});

test("a name that two files have is an ordinary link", async () => {
  await p.project.addTab(RESEARCH, "Research");
  const [one] = [await note("Plan"), await note("Plan", { tab: RESEARCH })];
  await ask("Which?", [one]);
  expect(read(`${DIR}/Which.md`)).toContain("Given: [Plan](<../Plan.md>)");
});

test("hidden boxes are not named, also when they are hidden later", async () => {
  const [open, secret] = [await note("Open"), await note("Surprise party")];
  await ask("Which?", [open, secret]);
  expect(read(`${DIR}/Which.md`)).toContain("Given: [[Open]], [[Surprise party]]");
  await p.project.setPrivate(secret, true);
  expect(read(`${DIR}/Which.md`)).toContain("Given: [[Open]]\n");
  await p.project.saveConversation(p.id, "saved");
  expect(p.map().items.find((one) => one.id === "saved")!.text).toContain("Given: Open\n");
});

test("hiding or removing a conversation takes its file away, also what was kept beside it", async () => {
  await ask("Which plants?");
  writeFileSync(join(root, DIR, "Which plants.md"), "mine now");
  await ask("More");
  expect(names()).toEqual(["Which plants (changed elsewhere).md", "Which plants.md"]);
  expect(read(`${DIR}/Which plants (changed elsewhere).md`)).toBe("mine now");
  await p.project.setPrivate(p.id, true);
  expect(existsSync(join(root, DIR))).toBe(false);
  await ask("Still hidden");
  expect(names()).toEqual([]);
  await p.project.setPrivate(p.id, false);
  expect(names()).toEqual(["Which plants.md"]);
  await p.project.remove(p.id);
  await write();
  expect(names()).toEqual([]);
  await p.project.restore([p.id]);
  await write();
  expect(names()).toEqual(["Which plants.md"]);
});

test("a file that the user moved is written where it is, and a deleted one comes back with the next answer", async () => {
  await ask("Which plants?");
  mkdirSync(join(root, "Mine"));
  renameSync(join(root, DIR, "Which plants.md"), join(root, "Mine/Talk.md"));
  await ask("More");
  expect([names(), read("Mine/Talk.md").includes("## User: More")]).toEqual([[], true]);
  rmSync(join(root, "Mine/Talk.md"));
  await p.project.rename(p.id, "Which plants?");
  await write();
  expect(names("Mine")).toEqual([]);
  await ask("Again");
  expect(names("Mine")).toEqual(["Talk.md"]);
});

test("the user's own file with that name is left alone", async () => {
  mkdirSync(join(root, DIR));
  writeFileSync(join(root, DIR, "Which plants.md"), "mine");
  await ask("Which plants?");
  expect([names(), read(`${DIR}/Which plants.md`)]).toEqual([["Which plants 2.md", "Which plants.md"], "mine"]);
});

test("it is off in a git repository and where files are kept apart, and the user can change that", async () => {
  await ask("Which plants?");
  expect([p.map().folder.conversations, names()]).toEqual([true, ["Which plants.md"]]);
  await p.project.keepConversations(false);
  expect([p.map().folder.conversations, existsSync(join(root, DIR))]).toEqual([false, false]);
  await p.project.close();
  rmSync(join(base, "home"), { recursive: true });
  mkdirSync(join(base, "home"));
  mkdirSync(join(root, ".git"));
  await open();
  await ask("Which trees?");
  expect([p.map().folder.conversations, names()]).toEqual([false, []]);
  await p.project.keepConversations(true);
  expect(names()).toEqual(["Which trees.md"]);
  await p.project.setPlace("contained", async () => {});
  await write();
  expect([names(), names(".wanderful/conversations")]).toEqual([[], ["Which trees.md"]]);
});

test("moving the canvas apart takes the files away when the user never chose", async () => {
  await ask("Which plants?");
  await p.project.setPlace("contained", async () => {});
  await write();
  expect([names(), names(".wanderful/conversations")]).toEqual([[], []]);
  await p.project.setPlace("expanded", async () => {});
  await write();
  expect([names(), existsSync(join(root, ".wanderful"))]).toEqual([["Which plants.md"], false]);
});
