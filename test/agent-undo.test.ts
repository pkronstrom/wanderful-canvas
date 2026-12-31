import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { change } from "../src/page/change.ts";
import type { AgentStep } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, p: Awaited<ReturnType<typeof openProject>>, tab: string, steps: AgentStep[];
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
  tab = p.map().tabs[0]!.id;
  steps = [];
  p.project.watch({ send: (event) => void (event.type === "step" && steps.push(structuredClone(event))), end: () => {} });
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});
const tool = () => p.last()?.parts.find((part) => part.type === "tool") as { ask?: { action: string; key: string } } | undefined;
const call = async (name: string, args: Record<string, unknown>) => {
  await p.do([name, args]);
  // What the user took back or did again counts as the user's, so the agent asks.
  const ended = await p.until("the end or a question", () => tool()?.ask ?? (p.last()?.state === "finished" && "ended"));
  if (ended !== "ended") await p.project.decide(p.id, ended.action, ended.key, true, false);
  await p.ended();
  expect(p.last().parts.find((part) => part.type === "tool")).toMatchObject({ state: "done" });
};
const note = async (title: string) => {
  await call("canvas_put", { text: `# ${title}` });
  return p.map().items.find((one) => one.title === title)!.id;
};
/** What the page sends, as the server passes it on. */
const send = async (path: string, body?: any) => {
  const [what, id, then] = path.split("/") as [string, string, string];
  if (what === "move") return p.project.moveBoxes(body);
  if (what === "layout") return p.project.setLayout(body.nodes, body.by);
  if (what === "badges") return p.project.setBadges(body.badges);
  if (what === "relations") return p.project.setRelations(body.relations);
  if (what === "frame") return p.project.setFrame({ ...body, id });
  if (then === "colour") return p.project.setColour(id, body.colour);
  if (then === "text") return p.project.editItem(id, body.text, body.stamp);
  return p.project.removeItem(id, then === "remove");
};
const back = async (all = steps) => { for (const one of [...all].reverse()) await change(one.back, send); };
const forth = async (all = steps) => { for (const one of all) await change(one.forth, send); };
/** What the user sees of the canvas. */
const seen = () => {
  const { items, frames, layout, relations, badges } = p.map();
  const there = new Set([...items, ...frames].filter((one) => !one.removed).map((one) => one.id));
  return JSON.parse(JSON.stringify({
    badges,
    items: items.filter((one) => !one.removed).map(({ id, tab, text, colour }) => ({ id, tab, text, colour })),
    frames: frames.filter((one) => !one.removed),
    layout: layout.filter((one) => there.has(one.id) && one.x !== undefined).map(({ id, x, y }) => ({ id, x, y })),
    lines: relations.filter((one) => !one.removed).map(({ id, from, to, label }) => ({ id, from, to, label })),
  }));
};
/** Does something, takes it back, and does it again. */
const both = async (what: AgentStep["what"], work: () => Promise<unknown>) => {
  steps = [];
  const before = seen();
  await work();
  const after = seen();
  expect(after).not.toEqual(before);
  expect(steps.length).toBeGreaterThan(0);
  expect(new Set(steps.map((one) => one.what))).toEqual(new Set([what]));
  const mine = [...steps];
  await back(mine);
  expect(seen()).toEqual(before);
  await forth(mine);
  expect(seen()).toEqual(after);
};

test("the user takes back what an agent made, wrote and removed, and does it again", async () => {
  await both("made", () => note("Fern"));
  const id = p.map().items[0]!.id;
  await both("wrote", () => call("canvas_put", { id, text: "# Fern\n\nLikes shade." }));
  await both("removed", () => call("canvas_remove", { ids: [id] }));
});

test("the user takes back how an agent arranged the canvas", async () => {
  const [a, b, c] = [await note("Fern"), await note("Moss"), await note("Spade")];
  await p.project.setLayout([a, b, c].map((id, at) => ({ id, x: at * 400, y: 0, w: 300, h: 100 })), "page");
  await both("arranged", () => call("canvas_group", { groups: [{ title: "Plants", ids: [a, b] }, { title: "Tools", ids: [c], colour: "red" }] }));
  await both("arranged", () => call("canvas_group", { groups: [{ title: "Steps", ids: [b, a], list: true }] }));
  await both("arranged", () => call("canvas_group", { groups: [{ title: "Steps", ids: [], list: false }] }));
  await both("arranged", () => call("canvas_group", { groups: [{ title: "Plants", ids: [a, b] }] }));
  await both("removed", () => call("canvas_remove", { ids: ["Plants"] }));
  await back();
  await both("arranged", () => call("canvas_badge", { badges: [{ what: [a, "Plants"], badge: "✅" }] }));
  // Boxes that change their group, one that is empty then and goes, and another that keeps some.
  await both("arranged", () => call("canvas_group", { groups: [{ title: "Tools", ids: [b] }, { title: "Rest", ids: [c] }] }));
  await both("arranged", () => call("canvas_group", { groups: [{ title: "Tools", ids: [a] }] }));
  await both("arranged", () => call("canvas_place", { moves: [{ what: "Rest", side: "left", of: "Tools" }] }));
  await both("arranged", () => call("canvas_colour", { colours: [{ what: [a, "Rest"], colour: "blue" }, { what: ["Tools"], colour: "none" }] }));
  await both("arranged", () => call("canvas_line", { lines: [{ from: a, to: c, label: "needs" }] }));
  await both("arranged", () => call("canvas_line", { remove: [p.map().relations[0]!.id.slice(0, 8)] }));
});

test("the user takes back what an agent copied and moved to another canvas", async () => {
  const other = crypto.randomUUID();
  await p.project.addTab(other, "Other");
  const [a, b] = [await note("Fern"), await note("Moss")];
  await call("canvas_group", { groups: [{ title: "Plants", ids: [a, b] }] });
  await both("made", () => call("canvas_move", { ids: [a], canvas: other.slice(0, 8), copy: true }));
  await both("moved", () => call("canvas_move", { ids: [a], canvas: other.slice(0, 8) }));
  expect(steps.at(-1)!.tab).toBe(tab); // it is taken back where it went from
});

test("what changed nothing is no step", async () => {
  const id = await note("Fern");
  await call("canvas_group", { groups: [{ title: "Plants", ids: [id] }] });
  steps = [];
  await call("canvas_group", { groups: [{ title: "Plants", ids: [id] }] });
  expect(steps).toEqual([]);
});

test("words that the user changed since then stay", async () => {
  const id = await note("Fern");
  steps = [];
  await call("canvas_put", { id, text: "# Fern\n\nLikes shade." });
  const mine = [...steps];
  await p.project.editItem(id, "# Fern\n\nLikes sun.", p.map().items[0]!.stamp);
  await expect(back(mine)).rejects.toThrow();
  expect(p.map().items[0]!.text).toContain("Likes sun.");
});

test("a lock that came later stays when a place is taken back", async () => {
  const [a, b] = [await note("Fern"), await note("Moss")];
  await p.project.setLayout([{ id: a, x: 0, y: 0, w: 300, h: 100 }, { id: b, x: 900, y: 0, w: 300, h: 100 }], "page");
  steps = [];
  await call("canvas_place", { moves: [{ what: a, side: "right", of: b }] });
  const mine = [...steps];
  await p.project.setLayout([{ ...p.map().layout.find((one) => one.id === a)!, locked: true }], "page");
  await back(mine);
  expect(p.map().layout.find((one) => one.id === a)).toMatchObject({ locked: true });
});
