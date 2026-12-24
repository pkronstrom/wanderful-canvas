import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { folders, openProject } from "./helpers.ts";
import { CHANGES } from "../src/outside.ts";

const OTHER = "0ther000-canvas";
let base: string;
let p: Awaited<ReturnType<typeof openProject>>;
beforeEach(async () => {
  ({ base } = folders());
  p = await openProject(base);
  await p.project.addTab(OTHER, "Other");
  await p.project.conversation(undefined, OTHER);
});
afterEach(async () => {
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});

const item = (id: string) => p.map().items.find((one) => one.id === id)!;
const ref = async (text: string, tab = OTHER) => {
  const id = crypto.randomUUID();
  await p.project.addItem({ id, tab, kind: "ref", text });
  return id;
};
const done = (of: string) => p.until("the end", () => p.view(of).exchanges.at(-1)?.closed && p.view(of).exchanges.at(-1)!);
const ask = async (question: string, items: string[] = [], of = p.id, named: string[] = []) => {
  await p.project.ask(of, crypto.randomUUID(), question, items, named);
  return done(of);
};
/** A new conversation on the other canvas. */
const start = async (question: string, items: string[] = [], named: string[] = []) => {
  const id = crypto.randomUUID();
  await p.project.branch({ id, tab: OTHER, questionId: `${id}-1`, question, items, named });
  await done(id);
  return id;
};
const sent = () => String(p.fake.sent.at(-1));
const open = (id: string, more = {}) => `DO ${JSON.stringify([["canvas_open", { id, ...more }]])}`;
const outputs = (of: string) => p.view(of).exchanges.at(-1)!.parts.flatMap((part) => (part.type === "tool" ? [part.output] : [])).join("\n");

test("a reference to a conversation gives a preview with its map, and its new answers go along once", async () => {
  const first = await ask("Which ferns like shade?");
  await ask("And in a pot?");
  await p.project.rename(p.id, "Ferns");
  await p.project.branch({ id: "br-hostas", from: first.id, questionId: "bq", question: "What about hostas?" });
  await done("br-hostas");
  const box = await ref(`box/${p.id}`);
  expect(item(box)).toMatchObject({ kind: "ref", title: "Ferns", text: `box/${p.id}`, tab: OTHER, version: 1 });

  const me = await start("What did I find?", [box]);
  for (const words of ['Conversation "Ferns"', 'on the canvas "Main"', "Only a preview", "Which ferns like shade?", "And in a pot?", "Latest answer, to question 2", "only names, nothing here was read", 'branches: br-hosta "What about hostas?"']) expect(sent()).toContain(words);
  expect(p.view(me).exchanges[0]!.used).toMatchObject([{ id: box, kind: "ref", title: "Ferns", version: 1, card: true }]);
  expect(item(box).attached).toEqual([me]);

  await ask("Again?", [box], me);
  expect(p.view(me).exchanges.at(-1)!.used).toBeUndefined();
  await ask("A third question");
  await p.until("a new version", () => item(box).version === 2);
  await ask("A fourth question");
  await Bun.sleep(50);
  // Nobody was given version 2 yet, so it has the new answer too.
  expect(item(box).version).toBe(2);
  await ask("And now?", [box], me);
  expect(sent()).toContain("Changed since you were given it");
  expect(sent()).toContain("A fourth question");
  await ask("Still?", [box], me);
  expect(p.view(me).exchanges.at(-1)!.used).toBeUndefined();
});

test("all of it or only the name goes when the user says so, and opening a reference opens what it points to", async () => {
  await ask("Which ferns like shade?");
  const box = await ref(`box/${p.id}`);
  const all = await start("Read it", [box], [`all:${box}`]);
  expect(sent()).toContain("Question 1 (answered):\nWhich ferns like shade?");
  expect(p.view(all).exchanges[0]!.seen).toMatchObject([{ id: p.id, all: true }]);
  await start("Just know it", [box], [box]);
  expect(sent()).toContain("Only the name");
  const me = await start(open(box.slice(0, 8)));
  expect(outputs(me)).toContain("Which ferns like shade?");
  expect(p.view(me).exchanges[0]!.seen).toMatchObject([{ id: p.id }]);
});

test("a reference to an answer gives that answer, and never goes again", async () => {
  const first = await ask("Which ferns like shade?");
  await ask("And in a pot?");
  const box = await ref(`box/${p.id}/${first.id}`);
  expect(item(box).title).toBe("Which ferns like shade?");
  const me = await start("So?", [box]);
  expect(sent()).toContain("Question 1 and its answer");
  expect(sent()).toContain("Which ferns like shade?");
  expect(sent()).not.toContain("And in a pot?");
  await ask("More");
  await ask("Again?", [box], me);
  expect(p.view(me).exchanges.at(-1)!.used).toBeUndefined();
  // Asking the question again moves the answer to an earlier conversation, which stays because of the reference.
  const back = await p.project.rewind(first.id, { questionId: "new", question: "Which mosses?" });
  await done(p.id);
  expect(back.removed).toBe(false);
  await start("And now?", [box]);
  expect(sent()).toContain("Which ferns like shade?");
});

test("a reference to a note gives the note with where it is, and one to a reference points to the same", async () => {
  await p.project.addItem({ id: "note0001", kind: "note", text: "# Soil\n\nPeat free" });
  const box = await ref("box/note0001");
  const second = await ref(`box/${box}`);
  expect([item(box).text, item(second).text]).toEqual(["box/note0001", "box/note0001"]);
  const me = await start("What soil?", [box]);
  expect(sent()).toContain("Peat free");
  expect(sent()).toContain('on the canvas "Main"');
  await p.project.editItem("note0001", "# Soil\n\nWith sand");
  await p.until("a new version", () => item(box).version === 2);
  expect(item("note0001").version).toBe(2);
  await ask("And now?", [box], me);
  expect(sent()).toContain("With sand");
  await ask("Still?", [box], me);
  expect(p.view(me).exchanges.at(-1)!.used).toBeUndefined();
});

test("nothing about something private gets out by a reference", async () => {
  await ask("The surprise party");
  await p.project.addItem({ id: "secret01", kind: "note", text: "# Presents\n\nA bicycle" });
  const talk = await ref(`box/${p.id}`), note = await ref("box/secret01");
  await p.project.setPrivate(p.id, true);
  await p.project.setPrivate("secret01", true);
  await p.project.setPinned(note, true);
  const leaks = (text: string) => ["surprise", "Presents", "bicycle", "secret01", p.id.slice(0, 8)].filter((one) => text.includes(one));
  const me = await start("What is this?", [talk, note]);
  expect(sent().match(/something of the user that is private/g)).toHaveLength(2);
  expect(leaks(sent())).toEqual([]);
  expect(leaks(JSON.stringify(p.view(me).exchanges[0]))).toEqual([]);
  for (const action of [["canvas", {}], ["canvas", { search: "surprise" }], ["canvas", { search: "Presents" }], ["canvas_open", { id: note }], ["canvas_open", { id: talk }]]) {
    await ask(`DO ${JSON.stringify([action])}`, [], me);
    // The words that it searched for are its own.
    const own = String((action[1] as { search?: string }).search);
    expect(leaks(outputs(me).replaceAll(own, ""))).toEqual([]);
  }
  expect(leaks(await p.project.pickup(OTHER, { all: true }))).toEqual([]);
  // Once it is no secret any more, it goes along.
  await p.project.setPrivate("secret01", false);
  await ask("And now?", [note], me);
  expect(sent()).toContain("bicycle");
});

test("agents in other programs do not hear the name of what is private by a reference", async () => {
  await ask("Which ferns like shade?");
  await p.project.rename(p.id, "Secret ferns");
  const box = await ref(`box/${p.id}`);
  await p.project.setPrivate(p.id, true);
  const said = [await CHANGES.remove!(p.project, OTHER, { box }), await CHANGES.restore!(p.project, OTHER, { box }), await p.project.pickup(OTHER, { all: true })].join("\n");
  expect(said).toContain("Something private");
  expect(said).not.toContain("Secret");
});

test("a private branch is not on the map of what a reference shows", async () => {
  const first = await ask("Which ferns like shade?");
  await p.project.branch({ id: "hidden00", from: first.id, questionId: "hq", question: "A secret plan" });
  await done("hidden00");
  await p.project.setPrivate("hidden00", true);
  await start("So?", [await ref(`box/${p.id}`)]);
  expect(sent()).toContain("Which ferns like shade?");
  expect(sent()).not.toContain("secret plan");
  expect(sent()).not.toContain("hidden00");
});

test("what was removed is said to be gone, and what never was here makes no reference", async () => {
  await ask("Which ferns like shade?");
  await p.project.rename(p.id, "Ferns");
  const box = await ref(`box/${p.id}`);
  await p.project.remove(p.id);
  const me = await start("So?", [box]);
  expect(sent()).toContain("The original was removed");
  expect(item(box).title).toBe("Ferns");
  await p.project.restore([p.id]);
  await ask("And now?", [box], me);
  expect(sent()).toContain("Latest answer");
  for (const text of ["box/nothing", "box/../x", "words", `box/${p.id}/nothing`]) await expect(ref(text)).rejects.toThrow();
  await expect(p.project.attach(box, p.id, true)).rejects.toThrow("this same conversation");
});

test("references are the same after a restart", async () => {
  await ask("Which ferns like shade?");
  const box = await ref(`box/${p.id}`);
  const me = await start("So?", [box]);
  const text = item(box).text;
  await p.project.close();
  p = await openProject(base);
  expect(item(box)).toMatchObject({ kind: "ref", text, attached: [me], version: 1 });
  await ask("Again?", [box], me);
  expect(p.view(me).exchanges.at(-1)!.used).toBeUndefined();
});

test("a reference to a canvas gives what is on it by name, each time that it is attached", async () => {
  await ask("Which ferns like shade?");
  await p.project.rename(p.id, "Ferns");
  await p.project.addItem({ id: "note0001", kind: "note", text: "# Soil\n\nPeat free" });
  await p.project.addItem({ id: "secret01", kind: "note", text: "# Presents" });
  await p.project.setPrivate("secret01", true);
  const main = p.map().tabs[0]!.id;
  const box = await ref(`canvas/${main}`);
  expect(item(box)).toMatchObject({ title: "Main", text: `canvas/${main}` });
  const me = await start("What is there?", [box]);
  for (const words of ["Only an overview", '"Ferns"', 'note0001 note "Soil"', "Last asked: Which ferns like shade?", "1 more are private"]) expect(sent()).toContain(words);
  for (const words of ["Presents", "Peat free"]) expect(sent()).not.toContain(words);
  // It is for one question, like a file.
  expect(item(box).attached).toEqual([]);
  await ask("Again", [box], me);
  expect(p.view(me).exchanges.at(-1)!.used).toMatchObject([{ id: box }]);
  for (const id of [box, main]) {
    await ask(open(id), [], me);
    expect(outputs(me)).toContain('note0001 note "Soil"');
  }
  // With very much on it the names go first, and what has no room is counted.
  for (let at = 0; at < 60; at++) await p.project.addItem({ id: `many${String(at).padStart(4, "0")}`, kind: "note", text: `# One of many notes ${at}` });
  await ask("Now?", [box], me);
  const given = sent().slice(sent().indexOf("[The canvas"), sent().indexOf("[End of the overview"));
  expect(given.length).toBeLessThan(2_050);
  expect(given).toMatch(/\[\d+ more\. canvas_open of /);
  await p.project.removeTab(main, true);
  await ask("And now?", [box], me);
  expect(sent()).toContain("The original was removed");
  await expect(ref(`canvas/${main}`)).rejects.toThrow("not here any more");
});

const goOn = async (from: string, question: string, more: { id?: string } = {}) => {
  const id = more.id ?? crypto.randomUUID();
  await p.project.branch({ id, tab: OTHER, here: true, from, questionId: `${id}-1`, question });
  await done(id);
  return id;
};
const talk = (id: string) => p.map().conversations.find((one) => one.id === id)!;

test("a branch goes on from a reference on another canvas with all of the history, and lives without its original", async () => {
  const main = p.map().tabs[0]!.id;
  const first = await ask("Which ferns like shade?");
  await p.project.branch({ id: "near0000", tab: OTHER, from: first.id, questionId: "nq", question: "An ordinary branch" });
  await done("near0000");
  // Only where it was asked for by name.
  expect(talk("near0000").tab).toBe(main);
  const far = await goOn(first.id, "And on this canvas?");
  expect(talk(far)).toMatchObject({ tab: OTHER, private: false, from: { exchange: first.id } });
  expect(p.fake.sent.join("\n")).toContain("Which ferns like shade?");
  await ask(`DO ${JSON.stringify([["canvas", {}]])}`, [], far);
  expect(outputs(far)).toContain(`branched from ${p.id.slice(0, 8)} "Which ferns like shade?" in the canvas "Main" after question 1`);

  // Removing the original takes what is on its own canvas along, and nothing else.
  expect((await p.project.remove(p.id)).sort()).toEqual([p.id, "near0000"].sort());
  expect(talk(far).removed).toBe(false);
  await ask("Still there?", [], far);
  // And bringing back a branch does not bring back what is on another canvas.
  await p.project.remove(far);
  await p.project.restore([far]);
  expect([talk(far).removed, talk(p.id).removed]).toEqual([false, true]);
  await p.project.restore([p.id]);
  await p.project.removeTab(main, true);
  await ask("And now?", [], far);
  expect(talk(far).removed).toBe(false);
});

test("a branch of a private conversation on another canvas is private, also after a restart", async () => {
  const first = await ask("The surprise party");
  await p.project.setPrivate(p.id, true);
  const far = await goOn(first.id, "And the cake?");
  expect(talk(far).private).toBe(true);
  await p.project.close();
  p = await openProject(base);
  expect(talk(far)).toMatchObject({ private: true, tab: OTHER });
  const other = await start(`DO ${JSON.stringify([["canvas", { search: "surprise" }]])}`);
  expect(outputs(other)).toContain("Nothing on the canvas");
});

test("a question that is asked again keeps the answer that another canvas goes on from", async () => {
  const first = await ask("Which ferns like shade?");
  const far = await goOn(first.id, "And here?");
  const back = await p.project.rewind(first.id, { questionId: "new", question: "Which mosses?" });
  expect(back.removed).toBe(false);
  await done(p.id);
  await ask("Still?", [], far);
  // The first question of the branch can be asked again too, with the same history before it.
  await p.project.rewind(`${far}-1`, { questionId: "again", question: "Or here?" });
  await done(far);
  expect(talk(far).from).toEqual({ exchange: first.id, quote: undefined } as never);
});

test("the preview of a long conversation stays short", async () => {
  for (let at = 0; at < 3; at++) await ask(`Question about ferns ${at} ${"and more words about them ".repeat(60)}`);
  expect(p.view().exchanges.flatMap((one) => one.parts).map((part) => (part.type === "text" ? part.text : "")).join("").length).toBeGreaterThan(4_000);
  await start("So?", [await ref(`box/${p.id}`)]);
  const given = sent().slice(sent().indexOf("[Conversation"), sent().lastIndexOf("The user's question:"));
  expect(given).toContain("Question about ferns 2");
  expect(given.length).toBeLessThan(2_100);
});

test("a branch of a private conversation on the same canvas is private too", async () => {
  const first = await ask("Which ferns like shade?");
  await p.project.setPrivate(p.id, true);
  await p.project.branch({ id: "br-same", from: first.id, questionId: "bs", question: "And hostas?" });
  await done("br-same");
  expect(p.map().conversations.find((one) => one.id === "br-same")!.private).toBe(true);
  await p.project.close();
  p = await openProject(base);
  expect(p.map().conversations.find((one) => one.id === "br-same")!.private).toBe(true);
});

test("a question about some boxes of one canvas gets its chats as previews beside the notes", async () => {
  await ask("Which ferns like shade?");
  const other = crypto.randomUUID();
  await p.project.branch({ id: other, questionId: `${other}-1`, question: "How often do I water moss?" });
  await done(other);
  const { tab } = p.view(p.id).conversation;
  const note = crypto.randomUUID();
  await p.project.addItem({ id: note, tab, kind: "note", text: "The garden faces north." });
  const boxes = [await ref(`box/${p.id}`, tab), await ref(`box/${other}`, tab), note];
  const id = crypto.randomUUID();
  await p.project.branch({ id, tab, questionId: `${id}-1`, question: "What goes together?", items: boxes });
  await done(id);
  for (const words of ["Which ferns like shade?", "How often do I water moss?", "The garden faces north.", "canvas_open"]) expect(sent()).toContain(words);
  expect(p.view(id).conversation.from).toBeUndefined();
  await ask(open(other), [], id);
  expect(outputs(id)).toContain("How often do I water moss?");
});
