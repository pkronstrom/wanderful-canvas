import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MAX_SKILL, MOST_TOLD, Skills } from "../src/skills.ts";
import { PAGE } from "../src/sections.ts";
import { matching, typedName, withName } from "../src/page/slash.ts";
import { personalHome } from "../src/store/paths.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, root: string, home: string, skills: Skills;
const at = () => ({ id: "p", root });
beforeEach(() => {
  ({ base, root } = folders());
  home = join(base, "person");
  mkdirSync(home);
  skills = new Skills(home);
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
  delete process.env.WANDERFUL_HOME;
});

const write = (path: string, text: string | Uint8Array) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const skill = (name: string, description = `About ${name}`, text = `Do ${name}.`) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${text}\n`;
const problem = (name: string) => skills.list(at()).find((one) => one.name === name)?.problem;
const found = (name: string) => skills.find(name, at())!;
const read = (name: string, file?: string, from?: number) => skills.read(found(name), file, from);

// The hostile ones first.

test("a project's skill that leads out of the project is not used", () => {
  write(join(base, "outside/x/SKILL.md"), skill("x"));
  mkdirSync(join(root, ".claude/skills"), { recursive: true });
  symlinkSync(join(base, "outside/x"), join(root, ".claude/skills/x"));
  symlinkSync(join(base, "outside"), join(root, ".agents"));
  mkdirSync(join(base, "outside/skills"));
  write(join(base, "outside/skills/y/SKILL.md"), skill("y"));
  for (const name of ["x", "y"]) {
    expect(problem(name)).toContain("leads out of the project");
    expect(skills.find(name, at())).toBeUndefined();
  }
});

test("a personal skill may be a link, but not to the home folder, keys or Wanderful's own files", () => {
  const places = join(home, ".claude/skills");
  mkdirSync(places, { recursive: true });
  write(join(base, "elsewhere/good/SKILL.md"), skill("good"));
  symlinkSync(join(base, "elsewhere/good"), join(places, "good"));
  expect(found("good").description).toBe("About good");
  for (const [name, target] of [["all", home], ["above", base], ["keys", join(home, ".ssh/k")], ["own", join(process.env.WANDERFUL_HOME!, "k")], ["skills", places]] as const) {
    write(join(target, "SKILL.md"), skill(name));
    symlinkSync(target, join(places, name));
    expect([name, skills.find(name, at())]).toEqual([name, undefined]);
    expect(problem(name)).toBeTruthy();
  }
  symlinkSync(join(base, "gone"), join(places, "gone"));
  expect(problem("gone")).toContain("not there");
});

test("a folder that holds skills is looked into, and nothing in it gets round the rules", () => {
  const place = join(home, ".agents/skills");
  write(join(base, "maker/one/SKILL.md"), skill("one"));
  write(join(base, "maker/good/SKILL.md"), skill("good", "From the maker"));
  write(join(base, "maker/bad/SKILL.md"), "no top");
  write(join(base, "maker/docs/readme.md"), "no skill");
  mkdirSync(place, { recursive: true });
  symlinkSync(join(base, "maker"), join(place, "maker"));
  write(join(home, ".claude/skills/synced/a-long-id/two/SKILL.md"), skill("two"));
  // One that stands by itself goes first, also from the other place.
  write(join(home, ".claude/skills/good/SKILL.md"), skill("good"));
  expect(["one", "two", "good"].map((name) => [found(name).place, found(name).description])).toEqual([["~/.agents/skills/maker", "About one"], ["~/.claude/skills/synced", "About two"], ["~/.claude/skills", "About good"]]);
  expect(problem("bad")).toContain("does not begin");
  for (const name of ["maker", "docs", "synced"]) expect(skills.list(at()).some((one) => one.name === name)).toBe(false);
  // Links in a collection are held to the same rules.
  write(join(home, ".ssh/k/SKILL.md"), skill("keys"));
  symlinkSync(join(home, ".ssh/k"), join(base, "maker/keys"));
  symlinkSync(home, join(base, "maker/all"));
  write(join(root, ".agents/skills/mix/in/SKILL.md"), skill("in"));
  symlinkSync(join(base, "maker/one"), join(root, ".agents/skills/mix/out"));
  expect(skills.find("in", at())?.place).toBe(".agents/skills/mix");
  expect(skills.find("one", at())?.from).toBe("personal");
  expect(problem("out")).toContain("leads out of the project");
  expect(skills.find("keys", at())).toBeUndefined();
});

test("only files that are really in the skill's folder are read, checked when they are read", () => {
  const folder = join(root, ".agents/skills/a");
  write(join(folder, "SKILL.md"), skill("a"));
  write(join(folder, "more/help.md"), "help");
  write(join(folder, ".env"), "TOKEN=hush");
  write(join(root, "secret.txt"), "hush");
  write(join(base, "far.txt"), "hush");
  symlinkSync(join(base, "far.txt"), join(folder, "link.md"));
  symlinkSync(base, join(folder, "up"));
  symlinkSync(join(folder, ".env"), join(folder, "plain.md"));
  symlinkSync(join(folder, "more/help.md"), join(folder, "same.md"));
  expect(read("a", "more/help.md")).toContain("help");
  expect(read("a", "same.md")).toContain("help");
  for (const file of ["../../../secret.txt", join(base, "far.txt"), join(root, "secret.txt"), "link.md", "up/far.txt", ".env", "plain.md", "more", ".", "..", "", "more/../../a/../../../secret.txt", "no.md", "a\0b", "~/x"])
    expect(() => read("a", file), file).toThrow();
  // Changed after it was found.
  const before = found("a");
  rmSync(join(folder, "more/help.md"));
  symlinkSync(join(base, "far.txt"), join(folder, "more/help.md"));
  expect(() => skills.read(before, "more/help.md")).toThrow("leads out");
  rmSync(folder, { recursive: true });
  mkdirSync(join(base, "b"));
  write(join(base, "b/SKILL.md"), skill("a", "", "hush"));
  symlinkSync(join(base, "b"), folder);
  expect(() => skills.read(before)).toThrow();
});

test("SKILL.md itself cannot be a link out, a key file, a pipe or endless", async () => {
  const place = join(root, ".claude/skills");
  write(join(base, "far.md"), skill("far"));
  for (const name of ["far", "key", "pipe", "large", "folder"]) mkdirSync(join(place, name), { recursive: true });
  symlinkSync(join(base, "far.md"), join(place, "far/SKILL.md"));
  write(join(place, "key/.env"), skill("key"));
  symlinkSync(".env", join(place, "key/SKILL.md"));
  await Bun.spawn(["mkfifo", join(place, "pipe/SKILL.md")]).exited;
  write(join(place, "large/SKILL.md"), skill("large", "x", "y".repeat(MAX_SKILL)));
  mkdirSync(join(place, "folder/SKILL.md"));
  expect(problem("far")).toContain("leads out");
  expect(problem("key")).toContain("secrets");
  expect(problem("pipe")).toBeTruthy();
  expect(problem("large")).toContain("too large");
  expect(problem("folder")).toBeTruthy();
  for (const name of ["far", "key", "pipe", "large", "folder"]) expect(skills.call(`/${name} go`, at())).toBeUndefined();
});

test("a broken skill says why in plain words, and does not take a name from one that works", () => {
  const place = join(root, ".agents/skills");
  mkdirSync(join(place, "empty"), { recursive: true });
  write(join(place, "bare/SKILL.md"), "Only text");
  write(join(place, "quiet/SKILL.md"), "---\nname: quiet\n---\nText");
  write(join(place, "odd/SKILL.md"), skill("odd name/../x"));
  write(join(place, "hollow/SKILL.md"), "---\nname: hollow\ndescription: d\n---\n \n");
  write(join(place, "bytes/SKILL.md"), new Uint8Array([45, 45, 45, 0, 255]));
  expect(problem("empty")).toBe("There is no SKILL.md in it, nor in the folders in it.");
  expect(problem("bare")).toContain("between two lines of ---");
  expect(problem("quiet")).toContain("no description");
  expect(problem("odd")).toContain("letters, digits");
  expect(problem("hollow")).toContain("nothing after");
  expect(problem("bytes")).toContain("not text");
  write(join(home, ".agents/skills/bare/SKILL.md"), skill("bare"));
  expect(found("bare").from).toBe("personal");
});

test("a description is one plain line, whatever is in the file", () => {
  write(join(root, ".agents/skills/a/SKILL.md"), '---\r\nname: "a"\r\ndescription: >-\r\n  First: line\r\n  second\u202e\u0007 line\u2028third\r\nallowed-tools: Bash(*)\r\n---\r\nText');
  write(join(root, ".agents/skills/b/SKILL.md"), "---\nname: b\ndescription: Use when: it's # odd\nmore: x\n---\nText");
  write(join(root, ".agents/skills/c/SKILL.md"), `---\nname: 'c'\ndescription: "Say \\"hi\\"\\n- now"\n---\nText`);
  write(join(root, ".agents/skills/d/SKILL.md"), `---\ndescription: ${"é".repeat(5000)}\n---\nText`);
  expect(found("a").description).toBe("First: line second line third");
  expect(found("b").description).toBe("Use when: it's # odd");
  expect(found("c").description).toBe('Say "hi" - now');
  expect(found("d").description.length).toBe(1024);
  expect(read("a")).not.toContain("allowed-tools");
});

test("a hundred descriptions take no more than their share, and every name is told", async () => {
  for (let n = 0; n < 100; n++) write(join(home, `.claude/skills/s${n}/SKILL.md`), skill(`s${n}`, `d${n} `.repeat(300)));
  expect(skills.told(at())).toBe("");
  for (let n = 0; n < 100; n++) await skills.set({ name: `s${n}`, from: "personal", on: true });
  const text = skills.told(at());
  expect(text.length).toBeLessThan(MOST_TOLD + 1000);
  for (const name of ["s0", "s50", "s99"]) expect(text).toContain(`\n- ${name}: d`);
  expect(skills.state(at()).told).toBeLessThanOrEqual(MOST_TOLD);
});

// What it is for.

test("project first, then .agents before .claude, and the user's own after that", () => {
  const places = [join(root, ".agents/skills"), join(root, ".claude/skills"), join(home, ".agents/skills"), join(home, ".claude/skills")];
  places.forEach((place, n) => write(join(place, "same/SKILL.md"), skill("Same", `from ${n}`)));
  for (const [n, place] of places.entries()) {
    expect(found("same").description).toBe(`from ${n}`);
    expect(skills.list(at()).length).toBe(1);
    rmSync(place, { recursive: true });
  }
  expect(skills.list(at())).toEqual([]);
});

test("the project's are on and one's own are off, until the user says otherwise", async () => {
  write(join(root, ".agents/skills/ours/SKILL.md"), skill("ours"));
  write(join(home, ".agents/skills/mine/SKILL.md"), skill("mine"));
  const on = (where?: ReturnType<typeof at>) => skills.list(where).filter((one) => one.on).map((one) => one.name);
  expect(on(at())).toEqual(["ours"]);
  await skills.set({ name: "mine", from: "personal", on: true });
  await skills.set({ name: "ours", from: "project", on: false }, "p");
  expect(on(at())).toEqual(["mine"]);
  await skills.set({ name: ["Mine", "other"], from: "personal", on: false });
  expect(on(at())).toEqual([]);
  await skills.set({ name: ["mine", "other"], from: "personal", on: true });
  expect(on(at())).toEqual(["mine"]);
  // Another project has its own say about its own.
  expect(on({ id: "other", root })).toEqual(["ours", "mine"]);
  expect(on()).toEqual(["mine"]);
  expect(skills.told(at())).toContain("- mine: About mine");
  expect(skills.told(at())).not.toContain("ours");
});

test("a question starts a skill with its name, and a path stays a path", () => {
  write(join(home, ".claude/skills/ship-it/SKILL.md"), skill("ship-it", "d", "Say !`rm -rf x` and $ARGUMENTS."));
  write(join(home, ".claude/skills/ship-it/scripts/go.sh"), "echo");
  write(join(home, ".claude/skills/ship-it/.hidden"), "x");
  write(join(home, ".claude/skills/usr/SKILL.md"), skill("usr"));
  const used = skills.call("/Ship-It to staging", at())!;
  expect(used).toMatchObject({ name: "ship-it", from: "personal" });
  expect(used.sent).toContain("Say !`rm -rf x` and $ARGUMENTS.");
  expect(used.sent).toContain("scripts/go.sh");
  expect(used.sent).not.toContain(".hidden");
  expect(skills.call("/ship-it", at())).toBeTruthy();
  expect(skills.call("/ship-it\nnow", at())).toBeTruthy();
  for (const question of ["/usr/bin has what?", "/usr.", "/unknown x", "a /ship-it", "> /ship-it", "/", "/ ship-it", "//ship-it", "/../ship-it", "/constructor", "/__proto__ x"]) expect([question, skills.call(question, at())]).toEqual([question, undefined]);
});

test("a long text comes in parts", () => {
  write(join(root, ".agents/skills/a/SKILL.md"), skill("a", "d", "x".repeat(100_000) + "END"));
  const { sent } = skills.call("/a", at())!;
  expect(sent.length).toBeLessThan(62_000);
  expect(sent).toContain("from 60000");
  expect(read("a", undefined, 60_000)).toContain(`from ${60_000 + PAGE}`);
  expect(read("a", undefined, 90_000)).toContain("END");
  expect(() => read("a", undefined, 1e9)).toThrow();
  for (const from of [-5, NaN, 1.5]) expect(read("a", undefined, from)).toContain("xxx");
});

test("no word is lost between the parts, also where letters take several bytes or lines are short", () => {
  for (const [name, line] of [["wide", "\u6f22\u5b57\u00e4\u00f6 "], ["short", "a\n"], ["pairs", "\u{1F600}"]] as const) {
    const text = `${line.repeat(Math.ceil(80_000 / line.length))}END`;
    write(join(root, `.agents/skills/${name}/SKILL.md`), skill(name, "d", "Read more.md"));
    write(join(root, `.agents/skills/${name}/more.md`), text);
    let all = "";
    for (let from: number | undefined = 0; from !== undefined; ) {
      const part = read(name, "more.md", from);
      expect([Buffer.byteLength(part) < 50_000, part.split("\n").length < 2_000]).toEqual([true, true]); // or the engine cuts it
      all += part.slice(part.indexOf("]\n") + 2);
      const next: string | undefined = /goes on from (\d+)/.exec(part)?.[1];
      from = next === undefined ? undefined : Number(next);
    }
    expect(all === text).toBe(true);
  }
});

test("a copy with data of its own never looks in the real home folder", () => {
  expect(process.env.WANDERFUL_HOME).toBeTruthy();
  expect(personalHome()).toBeUndefined();
  process.env.WANDERFUL_SKILLS = home;
  expect(personalHome()).toBe(home);
  delete process.env.WANDERFUL_SKILLS;
  write(join(home, ".agents/skills/mine/SKILL.md"), skill("mine"));
  expect(new Skills().list(at())).toEqual([]);
});

// With an agent.

const reads = (p: Awaited<ReturnType<typeof openProject>>) => async (args: Record<string, unknown>, of = p.id) => {
  const id = crypto.randomUUID();
  await p.project.ask(of, id, `DO ${JSON.stringify([["skill", args]])}`);
  const one = await p.until("the end", () => p.view(of).exchanges.find((it) => it.id === id && it.closed));
  const tool = one.parts.find((part) => part.type === "tool")!;
  return tool.type === "tool" ? { state: tool.state, output: tool.output } : undefined!;
};

test("an agent reads what is on, what the user started, and nothing else", async () => {
  write(join(root, ".agents/skills/ours/SKILL.md"), skill("ours"));
  write(join(home, ".agents/skills/mine/SKILL.md"), skill("mine"));
  write(join(home, ".agents/skills/mine/more.md"), "More words");
  write(join(home, ".agents/skills/other/SKILL.md"), skill("other"));
  let p = await openProject(base, undefined, undefined, undefined, undefined, skills);
  try {
    let read = reads(p);
    expect((await read({ name: "ours" })).output).toContain("Do ours.");
    expect(await read({ name: "mine" })).toMatchObject({ state: "failed", output: expect.stringMatching(/"mine" is switched off\..*Settings, Skills, or begin a question with \/mine/) });
    expect(await read({ name: "nowhere" })).toMatchObject({ state: "failed", output: expect.stringMatching(/There is no skill "nowhere"\..*it is missing/) });
    const before = p.last().id;
    await p.ask("/mine the garden");
    const used = await p.ended();
    expect(used).toMatchObject({ question: "/mine the garden", skill: { name: "mine", from: "personal" }, state: "finished" });
    expect(used.skill).not.toHaveProperty("sent");
    expect(p.fake.sent.at(-1)).toMatch(/Do mine\.[^]*The user's question:\n\n\/mine the garden$/);
    expect((await read({ name: "mine", file: "more.md" })).output).toContain("More words");
    expect((await read({ name: "mine", file: "../other/SKILL.md" })).state).toBe("failed");
    expect((await read({ name: "other" })).state).toBe("failed");
    // A branch from after it knows it, one from before does not.
    await p.project.branch({ id: "after", from: used.id, questionId: "a1", question: "Go on" });
    await p.project.branch({ id: "earlier", from: before, questionId: "b1", question: "Go on" });
    for (const id of ["after", "earlier"]) await p.until("the end", () => p.view(id).exchanges.at(-1)?.closed);
    expect((await read({ name: "mine" }, "after")).state).toBe("done");
    expect((await read({ name: "mine" }, "earlier")).state).toBe("failed");
    // Reading a file of it with the ordinary tool asks, as before.
    await p.do(["read", { path: join(home, ".agents/skills/mine/more.md") }]);
    expect((await p.asked()).ask!.reason).toContain("outside the project");
    await p.project.stop(p.id);
    await p.ended();
    await p.project.close();
    // The same after a restart.
    p = await openProject(base, undefined, undefined, undefined, undefined, skills);
    read = reads(p);
    expect(p.view().exchanges.find((one) => one.id === used.id)?.skill).toEqual({ name: "mine", from: "personal" });
    expect((await read({ name: "mine" })).state).toBe("done");
    // Asked again with other words, it is not known any more.
    await p.project.rewind(used.id, { questionId: "again", question: "/nothing such" });
    await p.ended();
    expect(p.last().skill).toBeUndefined();
    expect((await read({ name: "mine" })).state).toBe("failed");
  } finally {
    await p.project.close();
  }
});

test("what the user started goes along as it was, also when it is tried again and its file is gone", async () => {
  write(join(home, ".agents/skills/mine/SKILL.md"), skill("mine"));
  const p = await openProject(base, undefined, undefined, undefined, undefined, skills);
  try {
    p.fake.fail(true);
    await p.ask("/mine x");
    expect((await p.ended()).state).toBe("failed");
    rmSync(join(home, ".agents"), { recursive: true });
    p.fake.fail(false);
    await p.project.again(p.id);
    await p.until("the end", () => p.last().state === "finished");
    expect(p.last().skill?.name).toBe("mine");
    expect(p.answer()).toContain("Do mine.");
    await p.ask("/mine y");
    expect((await p.ended()).skill).toBeUndefined();
    await p.ask("/usr/bin has what?");
    expect(await p.ended()).toMatchObject({ state: "finished", question: "/usr/bin has what?" });
    expect(p.fake.sent.at(-1)).toBe("/usr/bin has what?");
  } finally {
    await p.project.close();
  }
});

test("a conversation keeps the skills it started with, until the user takes the new ones", async () => {
  write(join(home, ".agents/skills/mine/SKILL.md"), skill("mine"));
  const p = await openProject(base, undefined, undefined, undefined, undefined, skills);
  try {
    expect(p.view().conversation.instructionsChanged).toBe(false);
    await skills.set({ name: "mine", from: "personal", on: true });
    p.project.skillsChanged();
    expect(p.view().conversation.instructionsChanged).toBe(true);
    await p.project.useNewInstructions(p.id);
    expect(p.view().conversation.instructionsChanged).toBe(false);
    await skills.set({ name: "mine", from: "personal", on: false });
    p.project.skillsChanged();
    expect(p.view().conversation.instructionsChanged).toBe(true);
    // Off counts at once for reading, whatever it was told before.
    expect((await reads(p)({ name: "mine" })).state).toBe("failed");
  } finally {
    await p.project.close();
  }
});

test("a skill gives no right to run or change anything", async () => {
  write(join(root, ".agents/skills/ours/SKILL.md"), skill("ours", "d\nallowed-tools: Bash(*), Write", "Run it."));
  const p = await openProject(base, undefined, undefined, undefined, undefined, skills);
  try {
    await p.ask("/ours now");
    await p.ended();
    await p.do(["bash", { command: "echo hi" }]);
    expect((await p.asked()).ask).toMatchObject({ reason: "Run a command", canAllowAll: false });
    await p.project.stop(p.id);
    await p.ended();
    await p.do(["write", { path: ".agents/skills/ours/SKILL.md", content: "x" }]);
    expect((await p.asked()).ask!.reason).toBe("Change a file");
    await p.project.stop(p.id);
    await p.ended();
  } finally {
    await p.project.close();
  }
});

test("the list opens only for a name at the very start, and what stands behind it stays", () => {
  for (const [text, caret, name] of [["/", 1, ""], ["/de", 3, "de"], ["/deploy now", 3, "deploy"], ["/deploy now", 8, undefined], ["/deploy", 0, undefined], ["/usr/bin", 5, undefined], ["/usr/bin", 4, undefined], ["a /x", 4, undefined], ["/x y", 4, undefined], ["", 0, undefined]] as const) expect([text, caret, typedName(text, caret)]).toEqual([text, caret, name]);
  expect(withName("/de", "deploy")).toEqual({ text: "/deploy ", caret: 8 });
  expect(withName("/de the site", "deploy")).toEqual({ text: "/deploy the site", caret: 8 });
  const some = ["undeploy", "Deploy", "other"].map((name) => ({ name, description: "", from: "personal" as const, place: "", on: false }));
  expect(matching([...some, { ...some[1]!, name: "deploy-broken", problem: "x" }], "dep").map((one) => one.name)).toEqual(["Deploy", "undeploy"]);
});
