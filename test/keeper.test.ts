import { expect, test } from "bun:test";
import { Keeper, type Kept, type Slot, type Told } from "../src/page/keeper.ts";

/** A file that several windows change, with content that is its own hash. */
function world(content = "one") {
  const file = { content, online: true, copies: [] as string[], gone: new Set<string>() };
  const slots = new Map<Slot, Kept>();
  const open = () => {
    const shown: [string, number][] = [];
    const told: Told = {};
    const keeper = new Keeper({
      read: async (hash) => { await Bun.sleep(1); if (file.gone.has(hash)) throw new Error("Not found"); return hash; },
      save: async (text, based) => {
        await Bun.sleep(2);
        if (!file.online) return undefined;
        if (text !== file.content && based !== file.content) return "conflict";
        file.content = text;
        return { hash: text };
      },
      copy: async (text) => { await Bun.sleep(1); if (file.online) file.copies.push(text); return file.online; },
      show: (text, rev) => shown.push([text, rev]),
      tell: (what) => Object.assign(told, what),
      load: (slot) => slots.get(slot),
      store: (slot, kept) => void (kept ? slots.set(slot, kept) : slots.delete(slot)),
    }, 5);
    return { keeper, shown, told, edit: (text: string) => keeper.edited(text, shown.at(-1)![1]) };
  };
  return { file, slots, open };
}
const settle = () => Bun.sleep(60);

test("quick edits are saved, and nothing is left waiting", async () => {
  const { file, slots, open } = world();
  const a = open();
  await a.keeper.arrived("one");
  for (const text of ["two", "three", "four"]) a.edit(text);
  await settle();
  expect([file.content, file.copies, slots.size, a.told.unsaved]).toEqual(["four", [], 0, false]);
});

test("a conflict keeps the last of all waiting edits in a box of its own, once", async () => {
  const { file, slots, open } = world();
  const a = open();
  await a.keeper.arrived("one");
  file.content = "theirs";
  for (const text of ["mine 1", "mine 2", "mine 3"]) a.edit(text);
  await Bun.sleep(4);
  void a.keeper.arrived("theirs");
  await settle();
  expect([file.content, file.copies, slots.size, a.shown.at(-1)![0]]).toEqual(["theirs", ["mine 3"], 0, "theirs"]);
  a.edit("theirs and more");
  await settle();
  expect([file.content, file.copies.length]).toEqual(["theirs and more", 1]);
});

test("an edit on content that was replaced meanwhile never goes over the newer one", async () => {
  const { file, open } = world();
  const a = open();
  await a.keeper.arrived("one");
  const old = a.shown.at(-1)![1];
  file.content = "theirs";
  await a.keeper.arrived("theirs");
  // It was on its way when the newer content came.
  a.keeper.edited("one and mine", old);
  await settle();
  expect([file.content, file.copies]).toEqual(["theirs", ["one and mine"]]);
});

test("what could not be saved is there again after closing, and is saved then", async () => {
  const { file, slots, open } = world();
  const a = open();
  await a.keeper.arrived("one");
  file.online = false;
  a.edit("two");
  await settle();
  expect([a.told.unsaved, slots.get("edit")]).toEqual([true, { text: "two", base: "one" }]);
  file.online = true;
  const b = open();
  b.keeper.resume();
  void b.keeper.arrived("one");
  expect(b.keeper.text).toBe("two");
  await settle();
  expect([file.content, slots.size]).toEqual(["two", 0]);
});

test("left over edits do not go over what was written since", async () => {
  const { file, slots, open } = world("theirs");
  slots.set("edit", { text: "mine", base: "one" });
  const a = open();
  a.keeper.resume();
  void a.keeper.arrived("theirs");
  await settle();
  expect([file.content, file.copies, slots.size, a.shown.at(-1)![0]]).toEqual(["theirs", ["mine"], 0, "theirs"]);
});

test("a copy that could not be made waits, and can be tried again", async () => {
  const { file, slots, open } = world("theirs");
  const a = open();
  await a.keeper.arrived("one");
  a.edit("mine");
  await Bun.sleep(3);
  file.online = false;
  await settle();
  expect([a.told.unsaved, slots.get("mine")?.text]).toEqual([true, "mine"]);
  file.online = true;
  a.keeper.again();
  await settle();
  expect([file.copies, slots.size]).toEqual([["mine"], 0]);
});

test("content that was replaced while it was read is no problem", async () => {
  const { file, open } = world();
  const a = open();
  file.gone.add("one");
  void a.keeper.arrived("one");
  await a.keeper.arrived("two");
  await settle();
  expect([a.told.problem, a.shown.at(-1)![0]]).toEqual([undefined, "two"]);
});
