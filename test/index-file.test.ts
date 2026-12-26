import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { indexOf, MARK } from "../src/canvas/index-file.ts";
import { transcriptOf } from "../src/canvas/transcript.ts";
import type { Exchange, Item } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string;
let p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base, root } = folders());
  p = await openProject(base, undefined, undefined, "expanded");
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const read = (name = "Canvas.md") => readFileSync(join(root, name), "utf8");
const note = async (text: string) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, kind: "note", text });
  return id;
};
const exchange = (question: string, answer: string): Exchange => ({ id: "e", conversationId: "c", number: 1, question, state: "finished", parts: [{ type: "text", text: answer }], createdAt: 0, closed: true, sent: true });

test("the index lists boxes and conversations, and only counts hidden ones", async () => {
  await p.project.writeIndex();
  expect(existsSync(join(root, "Canvas.md"))).toBe(false);
  await note("Garden plan\nferns");
  await p.project.addItem({ id: "l", kind: "link", text: "https://example.com/a" });
  const secret = await note("Surprise party");
  await p.project.setPrivate(secret, true);
  await p.ask("Which plants?");
  await p.ended();
  await p.project.writeIndex();
  expect(read().split("\n")[0]).toBe(MARK);
  for (const line of ["- [Garden plan](<Garden plan.md>)", "- [example.com/a](<https://example.com/a>)", "- Which plants? · Seen: Which plants?", "1 hidden"]) expect(read().split("\n")).toContain(line);
  expect(read()).not.toContain("Surprise");
});

test("names cannot break the Markdown", () => {
  const item = { id: "i", tab: "t", kind: "file", title: "a](b) <i>", text: "" } as Item;
  const canvas = { name: "x", tabs: [{ id: "t", name: "Main" }], conversations: [{ id: "c", tab: "t", name: "*odd*" }], exchanges: [exchange("q", `# Head\n\n- [Ferns](https://x.example) and **hostas** ${"word ".repeat(60)}`)], items: [item], private: new Map<string, number>(), textOf: async () => undefined };
  const text = indexOf(canvas, () => "files/a](b) <i>.txt");
  expect(text).toContain("- [a\\](b) \\<i\\>](<files/a](b) %3Ci%3E.txt>)");
  expect(text).toMatch(/- \\\*odd\\\* · Head Ferns and hostas (word )+word…\n/);
});

test("the user's own Canvas.md is left alone, and ours is written only when it differs", async () => {
  writeFileSync(join(root, "Canvas.md"), "mine");
  await note("Plan");
  await p.project.writeIndex();
  expect([read(), read("Canvas 2.md").split("\n")[0]]).toEqual(["mine", MARK]);
  const { mtimeMs } = statSync(join(root, "Canvas 2.md"));
  await p.project.close();
  p = await openProject(base, undefined, undefined, "expanded");
  await p.project.writeIndex();
  expect([statSync(join(root, "Canvas 2.md")).mtimeMs, existsSync(join(root, "Canvas 3.md")), p.project.others()]).toEqual([mtimeMs, false, ["Canvas.md"]]);
  await p.project.setPlace("contained", async () => {});
  await p.project.writeIndex();
  expect([existsSync(join(root, "Canvas 2.md")), existsSync(join(root, ".wanderful/Canvas.md")), read()]).toEqual([false, true, "mine"]);
});

test("a conversation is saved as a note", async () => {
  await p.ask("Which plants?");
  await p.ended();
  await p.project.saveConversation(p.id, "saved");
  expect(p.map().items[0]).toMatchObject({ title: "Which plants?", text: "# Which plants?\n\n## User: Which plants?\n\n### Agent\n\nSeen: Which plants?\n", attached: [] });
  expect(transcriptOf("x", [exchange("one\ntwo", "a")])).toBe("# x\n\n## User: one two\n\n> one\n> two\n\n### Agent\n\na\n");
});
