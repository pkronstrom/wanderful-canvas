import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { MAX_PINS } from "../src/pins.ts";
import { ProjectDb } from "../src/store/project-db.ts";
import { ENGINE_VERSION } from "../src/engine/index.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, open: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base } = folders());
  open = await openProject(base);
});
afterEach(async () => {
  await open.project.close();
  rmSync(base, { recursive: true, force: true });
});
const note = async (id: string, text: string, pin = true) => (await open.project.addItem({ id, kind: "note", text, pin }), id);
/** Starts another conversation, and gives what its first question said about pins. */
const another = async (id: string) => {
  await open.project.branch({ id, questionId: `${id}-q`, question: "New here" });
  const first = await open.until("its answer", () => open.map().exchanges.find((one) => one.id === `${id}-q` && one.closed));
  return first.told?.map(({ title }) => title);
};
/** Asks, and gives what the question said about pins. */
const told = async (conversation = open.id, question = "Hello") => {
  const id = crypto.randomUUID();
  await open.project.ask(conversation, id, question);
  const exchange = await open.until("the end", () => open.map().exchanges.find((one) => one.id === id && one.closed));
  return (exchange.told ?? []).map(({ title, gone }) => (gone ? `-${title}` : title));
};

test("a conversation is told about pinned boxes once, and then only what changed", async () => {
  expect(await told()).toEqual([]);
  await note("11111111-a", "Garden plan\nsecret words inside");
  await note("22222222-b", "Loose", false);
  expect(await told()).toEqual(["Garden plan"]);
  const answer = JSON.stringify(open.last().parts);
  expect(answer).toContain("Garden plan");
  expect(answer).toContain("11111111");
  expect(answer).not.toContain("secret words");
  expect(await told()).toEqual([]);
  await open.project.editItem("11111111-a", "Garden plan\nother words");
  expect(await told()).toEqual(["Garden plan"]);
  expect(await told()).toEqual([]);
  await open.project.editItem("11111111-a", "Pond plan");
  expect(await told()).toEqual(["Pond plan"]);
  await open.project.setPinned("11111111-a", false);
  expect(await told()).toEqual(["-Pond plan"]);
  expect(await told()).toEqual([]);
  await open.project.setPinned("11111111-a", true);
  expect(await told()).toEqual(["Pond plan"]);
  await open.project.removeItem("11111111-a", true);
  expect(await told()).toEqual(["-Pond plan"]);
});

test("a branch knows what was told before it, and other conversations are told themselves", async () => {
  await note("11111111-a", "Plan");
  await told();
  const from = open.last().id;
  await note("22222222-b", "Later");
  await told();
  await open.project.branch({ id: "branch", from, questionId: "q", question: "Aside" });
  const first = await open.until("the branch", () => open.map().exchanges.find((one) => one.id === "q" && one.closed));
  expect(first.told?.map((one) => one.title)).toEqual(["Later"]);
  expect(await another("other")).toEqual(["Plan", "Later"]);
});

test("a pinned conversation is told to others and not to itself, and a hidden box is told to nobody", async () => {
  await told(open.id, "Heat pumps");
  await open.project.setPinned(open.id, true);
  expect(await told()).toEqual([]);
  expect(await another("other")).toEqual(["Heat pumps"]);
  await open.project.setPrivate(open.id, true);
  expect(await told("other")).toEqual(["-Heat pumps"]);
  await expect(open.project.setPinned(open.id, true)).rejects.toThrow();
  await open.project.setPrivate(open.id, false);
  expect(open.view().conversation.pinned).toBe(false);
});

test("only the newest are told when there are very many, and pins are kept", async () => {
  for (let at = 0; at < MAX_PINS + 2; at++) await note(`${at}`.padStart(8, "0"), `Note ${at}`);
  const all = await told();
  expect(all.length).toBe(MAX_PINS);
  expect(all[0]).toBe("Note 2");
  expect(await told()).toEqual([]);
  const db = await ProjectDb.open(join(base, "home/projects/p"), ENGINE_VERSION);
  expect((await db.items()).every((item) => item.pinned)).toBe(true);
  expect((await db.exchanges(open.id))[0]!.told?.length).toBe(MAX_PINS);
  await db.db.close();
});

test("only the first question on an empty canvas says that there is nothing to look for", async () => {
  const said = () => open.fake.sent.at(-1)!.includes("nothing else on the canvas");
  await told();
  expect(said()).toBe(true);
  await told();
  expect(said()).toBe(false);
  await another("33333333-c");
  expect(said()).toBe(false);
});

test("a first question does not call a canvas empty that has a box on it", async () => {
  await note("11111111-a", "Loose", false);
  await told();
  expect(open.fake.sent.at(-1)).not.toContain("nothing else on the canvas");
});

test("a conversation about a passage is named after the question, not the passage", async () => {
  await open.project.branch({ id: "44444444-d", questionId: "fourth", question: "> A passage\n> (from “Plan”)\n\nIs this right?" });
  expect(open.map().conversations.find((one) => one.id === "44444444-d")!.name).toBe("Is this right?");
});
