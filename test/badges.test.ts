import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import type { AgentStep, Pointed } from "../src/shared.ts";
import { meant } from "../src/page/refs.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, p: Awaited<ReturnType<typeof openProject>>, tab: string;
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
  tab = p.map().tabs[0]!.id;
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
type Tool = { state: string; output: string; ask?: unknown; box?: { id: string } };
const tool = () => p.last().parts.find((part) => part.type === "tool") as Tool;
const call = async (name: string, args: Record<string, unknown>) => (await p.do([name, args]), await p.ended(), tool());
const made = async (title: string) => (await call("canvas_put", { text: `# ${title}` }), p.map().items.find((one) => one.title === title)!.id);

test("an agent marks boxes, groups, chats and lines, sees the marks, and takes them off", async () => {
  const [a, b] = [await made("Fern"), await made("Moss")];
  await call("canvas_group", { groups: [{ title: "Plants", ids: [a] }] });
  await call("canvas_line", { lines: [{ from: a, to: b, label: "near" }] });
  const [frame, line] = [p.map().frames[0]!.id, p.map().relations[0]!.id];
  expect((await call("canvas_badge", { badges: [{ what: [a, "plants", p.id], badge: "✅" }, { what: [line.slice(0, 8)], badge: " Look  here " }] })).state).toBe("done");
  expect(p.map().badges).toEqual({ [a]: "✅", [frame]: "✅", [p.id]: "✅", [line]: "Look here" });
  const seen = (await call("canvas", {})).output;
  for (const words of [`${a.slice(0, 8)}: "✅"`, 'the frame "Plants": "✅"', `the line ${line.slice(0, 8)}: "Look here"`]) expect(seen).toContain(words);
  await call("canvas_badge", { badges: [{ what: [a, "Plants"], badge: "" }] });
  expect(p.map().badges).toEqual({ [p.id]: "✅", [line]: "Look here" });
});

test("the user's own box is marked without a question, and it can be taken back", async () => {
  const mine = crypto.randomUUID();
  await p.project.addItem({ id: mine, tab, kind: "note", text: "# Mine" });
  const steps: AgentStep[] = [];
  p.project.watch({ send: (event) => void (event.type === "step" && steps.push(structuredClone(event))), end: () => {} });
  expect(await call("canvas_badge", { badges: [{ what: [mine], badge: "⚠️" }] })).toMatchObject({ state: "done" });
  expect(steps.map((one) => [one.back, one.forth])).toEqual([[{ badges: [[mine, null]] }, { badges: [[mine, "⚠️"]] }]]);
  await p.project.setBadges(steps[0]!.back.badges!);
  expect(p.map().badges).toEqual({});
});

test("nothing is marked when one of them is not clear", async () => {
  const a = await made("Fern");
  for (const [badges, why] of [
    [[{ what: [a], badge: "✅" }, { what: ["Nowhere"], badge: "✅" }], "There is no Nowhere"],
    [[{ what: [a], badge: "x".repeat(25) }], "at most 24"],
    [[], "Give 1 to 200"],
  ] as const) expect(JSON.stringify(await call("canvas_badge", { badges }))).toContain(why);
  expect(p.map().badges).toEqual({});
});

test("a copy has the mark too", async () => {
  const [a, copy] = [await made("Fern"), crypto.randomUUID()];
  await p.project.setBadges([[a, "✅"]]);
  await p.project.duplicate({ items: [[a, copy]] });
  expect(p.map().badges).toEqual({ [a]: "✅", [copy]: "✅" });
});

test("an agent offers a way to a place", async () => {
  const a = await made("Fern");
  await call("canvas_group", { groups: [{ title: "Plants", ids: [a] }] });
  const points: Pointed[] = [];
  p.project.watch({ send: (event) => void (event.type === "point" && points.push(event)), end: () => {} });
  expect((await call("canvas_show", { what: a.slice(0, 8), text: "Decide on this" })).box).toMatchObject({ id: a });
  expect((await call("canvas_show", { what: "Plants", text: "All of them" })).box).toBeUndefined();
  expect(points).toMatchObject([{ id: a, tab, name: "Fern", text: "Decide on this", conversation: p.id }, { id: p.map().frames[0]!.id, name: "Plants" }]);
  expect(JSON.stringify(await call("canvas_show", { what: "Nowhere", text: "x" }))).toContain("There is no Nowhere");
});

test("a link in an answer finds a box by its id or name, and a group by its title", () => {
  const linked = { tabs: [], frames: [{ id: "f", title: "Plants" }], boxes: [{ id: "1a2b3c4d-0000", tab: "t", title: "Fern", kind: "note" as const }] };
  expect(["1a2b3c4d", "fern", "plants", "1, 2", "-f x"].map((words) => meant(words, linked)?.id)).toEqual(["1a2b3c4d-0000", "1a2b3c4d-0000", "f", undefined, undefined]);
});
