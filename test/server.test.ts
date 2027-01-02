import { isFolderName } from "../src/canvas/names.ts";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { type App, start } from "../src/app.ts";
import type { LiveEvent, ModelsState, ProjectInfo, SkillsState, AllowedCommands } from "../src/shared.ts";
import { fakeModels } from "./fake.ts";
import { folders } from "./helpers.ts";
import { ownPorts } from "../src/tools/sandbox.ts";

let base: string, root: string, app: App, origin: string, key: string;
const page = { html: "<p>page", js: "", pdf: "", css: "" };
beforeAll(async () => {
  ({ base, root } = folders());
  process.env.WANDERFUL_PORT = "0";
  process.env.WANDERFUL_ALSO = "mac.example:8447";
  app = await start(page, async (access) => access.models.setProvider(fakeModels().models.getProvider("faux")!));
  const address = new URL(app.address());
  origin = address.origin;
  key = new URLSearchParams(address.hash.slice(1)).get("key")!;
});
afterAll(async () => {
  await app.close();
  rmSync(base, { recursive: true, force: true });
  delete process.env.WANDERFUL_HOME;
  delete process.env.WANDERFUL_PORT;
  delete process.env.WANDERFUL_ALSO;
});
const call = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`${origin}/api/${path}`, { method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined, headers: { authorization: `Bearer ${key}`, ...headers } });

test("only a caller with the secret, the right address and no foreign website gets in", async () => {
  expect((await call("projects")).status).toBe(200);
  expect((await call("projects", undefined, { authorization: "" })).status).toBe(401);
  expect((await call("projects", undefined, { authorization: `Bearer ${"x".repeat(key.length)}` })).status).toBe(401);
  expect((await call("projects", undefined, { host: "evil.example" })).status).toBe(403);
  expect((await call("projects", undefined, { origin: "https://evil.example" })).status).toBe(403);
  expect((await call("projects", undefined, { origin })).status).toBe(200);
  expect((await call("%E0%A4%A")).status).toBe(400);
  const front = await fetch(origin);
  expect(await front.text()).not.toContain(key);
  expect(front.headers.get("content-security-policy")).toContain("default-src 'none'");
  // Pages that agents write have an origin of their own, whoever opens the frame, and cannot load or send anything.
  const frame = (await fetch(`${origin}/frame`)).headers.get("content-security-policy")!;
  expect(frame).toMatch(/^default-src 'none'.*frame-ancestors 'self'.*sandbox allow-scripts$/);
  expect(frame).not.toMatch(/connect-src|https?:|allow-same-origin/);
});

test("one more address is let in when it is set, over HTTPS only", async () => {
  const { serve } = await import("../src/server.ts");
  const one = serve({ port: 0, secret: "s", page, projects: { list: async () => [] } as never, access: {} as never, services: {} as never, jobs: {} as never, served: {} as never, db: {} as never, also: "mac.example.ts.net:8447" });
  const get = (headers: Record<string, string>) => fetch(`http://127.0.0.1:${one.port}/api/projects`, { headers: { authorization: "Bearer s", ...headers } }).then((answer) => answer.status);
  expect(await get({ host: "mac.example.ts.net:8447", origin: "https://mac.example.ts.net:8447" })).toBe(200);
  expect(await get({ host: "mac.example.ts.net:8447", origin: "http://mac.example.ts.net:8447" })).toBe(403);
  expect(await get({ host: "mac.example.ts.net:8447", origin: "https://evil.example" })).toBe(403);
  expect(await get({ host: "mac.example.ts.net" })).toBe(403);
  expect(await get({ host: "mac.example.ts.net:8447", authorization: "" })).toBe(401);
  await one.stop(true);
});

test("the page's large files are sent small, and kept only under their exact version", async () => {
  const { serve } = await import("../src/server.ts");
  const big = { html: '<link href="/app.css"><meta name="pdf" content="/pdf.js"><script src="/app.js"></script>', js: "let a = 1;\n".repeat(1000), css: "a { b: c }\n", pdf: "let pdf;\n" };
  const one = serve({ port: 0, secret: "s", page: big, projects: {} as never, access: {} as never, services: {} as never, jobs: {} as never, served: {} as never, db: {} as never });
  const at = `http://127.0.0.1:${one.port}`;
  const front = await fetch(at);
  expect(front.headers.get("cache-control")).toBe("no-store");
  const [, css, pdf, js] = /href="([^"]+)".*content="([^"]+)".*src="([^"]+)"/.exec(await front.text())!;
  const reader = await fetch(at + pdf);
  expect([await reader.text(), reader.headers.get("cache-control")]).toEqual([big.pdf, expect.stringContaining("immutable")]);
  const kept = await fetch(at + js, { headers: { "accept-encoding": "gzip" }, decompress: false });
  expect(kept.headers.get("cache-control")).toContain("immutable");
  expect(kept.headers.get("content-encoding")).toBe("gzip");
  const small = await kept.bytes();
  expect(small.length).toBeLessThan(500);
  expect(new TextDecoder().decode(Bun.gunzipSync(small))).toBe(big.js);
  const plain = await fetch(at + css, { headers: { "accept-encoding": "identity" } });
  expect(plain.headers.get("content-encoding")).toBeNull();
  expect(await plain.text()).toBe(big.css);
  for (const path of ["/app.js", "/app.js?v=old"]) expect((await fetch(at + path)).headers.get("cache-control")).toBe("no-store");
  await one.stop(true);
});

test("files go in and out as they are, only for a caller with the secret", async () => {
  const { id } = (await (await call("projects", { path: root, place: "contained" })).json()) as ProjectInfo;
  const headers = { authorization: `Bearer ${key}` };
  const bytes = new Uint8Array([0, 255, 1, 2]);
  expect((await fetch(`${origin}/api/projects/${id}/file`, { method: "POST", body: bytes })).status).toBe(401);
  const { hash } = (await (await fetch(`${origin}/api/projects/${id}/file`, { method: "POST", body: bytes, headers })).json()) as { hash: string };
  const back = await fetch(`${origin}/api/projects/${id}/file/${hash}`, { headers });
  expect(back.headers.get("content-type")).toBe("application/octet-stream");
  expect(await back.bytes()).toEqual(bytes);
  expect((await fetch(`${origin}/api/projects/${id}/file/${hash}`)).status).toBe(401);
  expect((await call(`projects/${id}/file/..%2Fproject.db`)).status).toBe(404);
  expect((await call(`projects/${id}/item`, { id: "i", kind: "view" })).status).toBe(400);
  expect((await call(`projects/${id}/item`, { id: "i", kind: "note", text: "x".repeat(2_100_000) })).status).toBe(413);
});

test("a save from a plugin is refused for files that it only reads, and for too much text, and nothing in the file changes", async () => {
  const folder = `${base}/viewer`;
  mkdirSync(`${folder}/dist`, { recursive: true });
  writeFileSync(`${folder}/dist/view.js`, "1");
  writeFileSync(`${folder}/plugin.json`, JSON.stringify({ api: 2, id: "viewer", name: "Viewer", version: "1", description: "Shows", attaches: [{ to: "file.view", run: "dist/view.js", for: [".mine", ".log"], readOnly: [".log"] }] }));
  expect((await call("plugins/add", { folder })).status).toBe(200);
  await call("plugins/viewer/set", { enabled: true });
  const { id } = (await (await call("projects", { path: root, place: "contained" })).json()) as ProjectInfo;
  const put = async (item: string, name: string, words: string) => {
    const { hash } = (await (await fetch(`${origin}/api/projects/${id}/file`, { method: "POST", body: words, headers: { authorization: `Bearer ${key}` } })).json()) as { hash: string };
    expect((await call(`projects/${id}/item`, { id: item, kind: "file", name, file: hash })).status).toBe(200);
    return hash;
  };
  const save = async (item: string, more: object) => { const answer = await call(`projects/${id}/item/${item}/data`, more); return [answer.status, ((await answer.json()) as { error?: string }).error]; };
  const words = "one line\n".repeat(1_300_000);
  const [log, mine] = [await put("log", "Day.LOG", words), await put("mine", "Day.mine", "one")];
  expect(await save("log", { text: "two", stamp: log, plugin: "viewer" })).toEqual([400, "Viewer only reads this kind of file, so nothing was saved."]);
  expect((await save("log", { text: "two", stamp: log }))[0]).toBe(400);
  expect((await save("log", { text: "two", stamp: log, plugin: "other" }))[0]).toBe(400);
  // All of the large file is still there.
  expect(await (await fetch(`${origin}/api/projects/${id}/file/${log}`, { headers: { authorization: `Bearer ${key}` } })).text()).toBe(words);
  expect(await save("mine", { text: "x".repeat(1_500_001), stamp: mine, plugin: "viewer" })).toEqual([400, "This has become too big to save."]);
  expect(await save("mine", { text: "two", stamp: mine, plugin: "viewer" })).toEqual([200, undefined]);
});

test("a plugin changes only notes with its mark, and never over what somebody else wrote", async () => {
  const folder = `${base}/marker`;
  mkdirSync(`${folder}/dist`, { recursive: true });
  writeFileSync(`${folder}/dist/view.js`, "1");
  writeFileSync(`${folder}/plugin.json`, JSON.stringify({ api: 2, id: "marker", name: "Marker", version: "1", description: "Shows", attaches: [{ to: "file.view", run: "dist/view.js", notes: { key: "pie", values: ["yes"] } }] }));
  expect((await call("plugins/add", { folder })).status).toBe(200);
  await call("plugins/marker/set", { enabled: true });
  const { id } = (await (await call("projects", { path: root, place: "contained" })).json()) as ProjectInfo;
  const save = async (item: string, more: object) => { const answer = await call(`projects/${id}/item/${item}/text`, more); return [answer.status, (await answer.json()) as { error?: string; stamp?: string; text?: string }] as const; };
  const words = (n: number) => `---\npie: yes\n---\n${n}`;
  for (const [item, text] of [["marked", words(1)], ["plain", "words"]] as const) expect((await call(`projects/${id}/item`, { id: item, kind: "note", text })).status).toBe(200);
  const [, { stamp }] = await save("marked", { text: words(1), stamp: "" });
  expect(stamp).toBeString();
  expect((await save("marked", { text: words(2), stamp, plugin: "marker" }))[0]).toBe(200);
  expect(await save("marked", { text: words(3), stamp, plugin: "marker" })).toMatchObject([409, { text: words(2) }]);
  expect(await save("plain", { text: words(1), stamp: "", plugin: "marker" })).toMatchObject([400, { error: "Marker does not show this note any more, so nothing was saved." }]);
  expect((await save("marked", { text: words(4), stamp, plugin: "nobody" }))[0]).toBe(400);
  await call("plugins/marker/set", { enabled: false });
  const { stamp: now } = (await save("marked", { text: words(2), stamp }))[1];
  expect((await save("marked", { text: words(5), stamp: now, plugin: "marker" }))[0]).toBe(400);
});

test("a plugin is switched on in one step", async () => {
  const folder = `${base}/asker`;
  mkdirSync(`${folder}/dist`, { recursive: true });
  writeFileSync(`${folder}/dist/view.js`, "1");
  writeFileSync(`${folder}/plugin.json`, JSON.stringify({ api: 2, id: "asker", name: "Asker", version: "1", description: "Asks", attaches: [{ to: "file.view", run: "dist/view.js", for: [".asker"] }], wants: { find: { why: "Find", learns: "the words", web: "https://find.example/{q}" } } }));
  expect(((await (await call("plugins/add", { folder })).json()) as { enabled: boolean }).enabled).toBe(false);
  const all = (await (await call("plugins/asker/set", { enabled: true })).json()) as { id: string; enabled: boolean }[];
  expect(all.find(({ id }) => id === "asker")!.enabled).toBe(true);
  expect((await call("plugins/asker/allow", {})).status).toBe(404);
});

test("open a folder, pick a model, ask, and follow the answer", async () => {
  expect((await call("projects", { path: "relative" })).status).toBe(400);
  expect((await call("projects", { path: `${base}/none` })).status).toBe(400);
  const { id } = (await (await call("projects", { path: root, place: "contained" })).json()) as ProjectInfo;
  // Opening makes no conversation. The first question does.
  expect(await (await call(`projects/${id}/open`, {})).json()).toEqual({});
  const conversation = "first";
  expect((await call(`projects/${id}/branch`, { id: conversation, questionId: "q0", question: "hello", model: { provider: "faux", modelId: "faux-1" } })).status).toBe(200);
  const at = `projects/${id}/conversation/${conversation}`;
  // The only model there is was picked already.
  expect((await (await call("models")).json()) as ModelsState).toMatchObject({ suggested: { provider: "faux", modelId: "faux-1" }, models: [{ main: true, levels: ["off"] }] });
  expect((await call(`${at}/model`, { provider: "faux", modelId: "nope" })).status).toBe(400);
  expect((await call(`${at}/model`, { provider: "faux", modelId: "faux-1" })).status).toBe(200);
  expect((await call(`projects/${id}/branch`, { id: "b", questionId: "bq", question: "hi", model: { provider: "faux", modelId: "nope" } })).status).toBe(400);
  expect((await call("start", { provider: "faux", modelId: "nope" })).status).toBe(400);
  expect((await (await call("start", { provider: "faux", modelId: "faux-1" })).json()) as ModelsState).toMatchObject({ start: { modelId: "faux-1" } });
  expect(((await (await call("start", {})).json()) as ModelsState).start).toBeUndefined();
  const stop = new AbortController();
  const live = await fetch(`${origin}/api/projects/${id}/live`, { headers: { authorization: `Bearer ${key}` }, signal: stop.signal });
  expect((await call(`${at}/ask`, { id: "a", question: "hi" })).status).toBe(200);
  const events: LiveEvent[] = [];
  let rest = "";
  for await (const chunk of live.body!.pipeThrough(new TextDecoderStream() as never) as unknown as AsyncIterable<string>) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop()!;
    events.push(...lines.map((line) => JSON.parse(line)));
    if (lines.length && events.some((event) => event.type === "exchange" && event.exchange.id === "a" && event.exchange.state === "finished")) break;
  }
  stop.abort();
  expect(events[0]!.type).toBe("snapshot");
  expect(events.findLast((event) => event.type === "exchange")).toMatchObject({ exchange: { parts: [{ type: "text", text: "Seen: hello | hi" }] } });
});

test("the page can shorten the list of allowed commands, and add only what the server offers for a command", async () => {
  expect((await fetch(`${origin}/api/allowed`)).status).toBe(401);
  writeFileSync(`${process.env.WANDERFUL_HOME}/allowed.toml`, `[[allow]]\nproject = "/x"\ncommand = ["bun", "test"]\n`, { mode: 0o600 });
  const { rules } = (await (await call("allowed")).json()) as AllowedCommands;
  expect(rules).toEqual([{ id: expect.any(String), project: "/x", says: "bun test", added: "" }]);
  expect((await call("allowed/remove", { id: "other" })).status).toBe(400);
  // There is no way to send a rule.
  expect(((await (await call("allowed", { project: "/x", command: ["rm"], rules: [{ project: "/x", command: ["rm"] }] })).json()) as AllowedCommands).rules).toEqual(rules);
  expect(await (await call("allowed/remove", { id: rules[0]!.id })).json()).toMatchObject({ rules: [] });
  const { id } = (await (await call("projects", { path: root, place: "suggested" })).json()) as { id: string };
  expect(await (await call("allowed/offers", { project: id, command: "bun test" })).json()).toEqual([
    { id: "exact", says: "Exactly this", covers: ["bun test"] }, { id: "wider", says: "This, also with more after it", covers: ["bun test …"] },
  ]);
  for (const bad of [{ project: id, command: "rm x" }, { project: "other", command: "bun test" }]) expect((await call("allowed/add", { ...bad, choice: "exact" })).status).toBe(400);
  const { rules: [added] } = (await (await call("allowed/add", { project: id, command: "bun test", choice: "exact", rules: [{ project: "/x", command: ["rm"] }] })).json()) as AllowedCommands;
  expect(added).toMatchObject({ says: "bun test" });
  expect(await (await call("allowed/remove", { id: added!.id })).json()).toMatchObject({ rules: [] });
});

test("limited commands are kept from both ports of the app", () => {
  expect([...ownPorts]).toEqual([Number(new URL(origin).port), 8447]);
});

test("starting it twice finds the first one", async () => {
  const second = await start(page);
  expect(second.own).toBe(false);
  expect(second.address()).toBe(app.address());
  expect(await second.add(root)).toBeString();
});

test("a new folder asks where to keep the canvas, and a canvas can start without one", async () => {
  const empty = `${base}/empty`;
  mkdirSync(empty);
  expect(await (await call("projects", { path: empty })).json()).toMatchObject({ choose: true, suggested: "expanded", git: false });
  expect((await call("projects", { path: empty, place: "anywhere" })).status).toBe(400);
  const made = await (await call("projects", { path: empty, place: "suggested" })).json();
  expect(made).toMatchObject({ name: "empty", place: "expanded" });
  expect(await (await call("projects", { path: empty })).json()).toMatchObject({ id: (made as ProjectInfo).id });
  expect(await (await call("canvas", { about: "Heat pumps?" })).json()).toMatchObject({ name: "Heat pumps", place: "expanded" });
  expect(await (await call("settings")).json()).toEqual({ canvases: `${base}/canvases` });
  expect((await call("settings", { canvases: "relative" })).status).toBe(400);
});

test("skills are switched on in one project or for the user, and nowhere else", async () => {
  mkdirSync(`${root}/.agents/skills/ours`, { recursive: true });
  await Bun.write(`${root}/.agents/skills/ours/SKILL.md`, "---\nname: ours\ndescription: d\n---\nDo it.");
  const { id } = (await (await call("projects", { path: root, place: "contained" })).json()) as ProjectInfo;
  const names = async (path: string) => ((await (await call(path)).json()) as SkillsState).skills.map((one) => [one.name, one.on]);
  expect(await names(`skills/${id}`)).toEqual([["ours", true]]);
  expect(await names("skills")).toEqual([]);
  expect((await call(`skills/${id}`, { name: "ours", from: "project", on: false })).status).toBe(200);
  expect(await names(`skills/${id}`)).toEqual([["ours", false]]);
  for (const [path, body] of [["skills", { name: "ours", from: "project", on: true }], ["skills/none", { name: "ours", from: "project", on: true }], [`skills/${id}`, { name: "ours", from: "x", on: true }]] as const) expect((await call(path, body)).status).toBe(400);
});

test("the folder for the canvases takes a plain name only", () => {
  expect(["Canvases", "My boards", ".wanderful", ".boards", "Ääni"].filter((name) => !isFolderName(name))).toEqual([]);
  expect(["", "..", "a/b", "a:b", ".git", "files", "node_modules", " x", "x."].filter(isFolderName)).toEqual([]);
});

test("the way back from a sign-in needs no key, only a state that is open, and shows nothing of what came with it", async () => {
  const { fakeOnline } = await import("./fake-mcp-online.ts");
  const fake = fakeOnline({ closed: true });
  type State = import("../src/shared.ts").ConnectionsState;
  const send = (what: string, body: unknown, headers = {}) => call(`connections/${what}`, body, headers).then((answer) => answer.json());
  try {
    await send("add", { name: "<b>Fake", line: fake.address, shown: [fake.address], keys: {} });
    let one: State["connections"][number];
    do { await Bun.sleep(20); one = ((await (await call("connections")).json()) as State).connections[0]!; } while (one.signIn !== "needed");
    const nobody = await fetch(`${origin}/signed-in?state=%3Cscript%3E&code=x&error=%3Cscript%3E`);
    expect(nobody.status).toBe(400);
    expect(nobody.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(await nobody.text()).not.toContain("<script>");
    expect((await fetch(`${origin}/signed-in?state=x`, { headers: { host: "evil.example" } })).status).toBe(403);
    // Behind a server that does HTTPS, it leads back there.
    const away = (await send("sign-in", { id: one.id }, { host: "mac.example:8447" })) as { url: string };
    expect(new URL(away.url).searchParams.get("redirect_uri")).toBe("https://mac.example:8447/signed-in");
    const { url } = (await send("sign-in", { id: one.id })) as { url: string };
    expect(new URL(url).searchParams.get("redirect_uri")).toBe(`${origin}/signed-in`);
    const back = await fetch(url);
    expect([back.status, back.url.startsWith(`${origin}/signed-in`)]).toEqual([200, true]);
    expect(await back.text()).toContain("You are signed in to &lt;b&gt;Fake");
    expect((await fetch(back.url)).status).toBe(400);
    await send("remove", { id: one.id });
  } finally {
    await fake.stop();
  }
});
