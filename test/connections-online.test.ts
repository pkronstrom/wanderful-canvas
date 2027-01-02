import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Connections, found, TIMES } from "../src/connections/connections.ts";
import { ONLINE_LIMITS } from "../src/connections/online.ts";
import { reach } from "../src/connections/sign-in.ts";
import { besides, toolsFrom } from "../src/connections/tools.ts";
import { fakeOnline, type Ways } from "./fake-mcp-online.ts";
import { folders } from "./helpers.ts";

const BACK = "http://127.0.0.1:4811";
const before = { times: { ...TIMES }, limits: { ...ONLINE_LIMITS }, reach: { ...reach } };
let base: string, all: Connections, kept: Map<string, Record<string, string>>, fakes: ReturnType<typeof fakeOnline>[];
beforeEach(() => {
  ({ base } = folders());
  kept = new Map();
  fakes = [];
  all = new Connections({ read: async (id) => kept.get(id), write: async (id, keys) => void (keys ? kept.set(id, keys) : kept.delete(id)) });
});
afterEach(async () => {
  Object.assign(TIMES, before.times);
  Object.assign(ONLINE_LIMITS, before.limits);
  Object.assign(reach, before.reach);
  await all.close();
  await Promise.all(fakes.map((one) => one.stop()));
  rmSync(base, { recursive: true, force: true });
});
const fake = (ways: Ways = {}) => (fakes.push(fakeOnline(ways)), fakes.at(-1)!);
const one = () => all.state().connections[0]!;
const until = async <T>(what: string, find: () => T | undefined | false): Promise<T> => {
  for (const end = Date.now() + 5000; Date.now() < end; await Bun.sleep(10)) {
    const found = find();
    if (found) return found;
  }
  throw new Error(`Timed out: ${what} ${JSON.stringify(all.state())}`);
};
const add = (address: string, keys = {}) => all.add({ name: "Fake", line: address, shown: found(address).words, keys });
const on = async () => {
  await until("the tools", () => one().tools.length);
  all.switch(one().id, Object.fromEntries(one().tools.map(({ name, hash }) => [name, hash])), true);
};
const call = (args = { text: "hi" }) => all.call(all.offered()[0]!, args);
const failure = (work: Promise<unknown>) => work.then(() => { throw new Error("It worked"); }, (error: Error) => error.message);
const needed = (address: string) => add(address).then(() => until("the need", () => one().signIn === "needed"));
/** What a browser does: to the sign-in page, and the address that leads back to us. */
const browse = async (url: string) => new URL((await fetch(url, { redirect: "manual" })).headers.get("location")!);
const signIn = async () => all.signedIn((await browse(await all.signIn(one().id, BACK))).searchParams);

for (const ways of [{}, { stream: true }, { newer: true }, { newer: true, stream: true }] as Ways[])
  test(`tools of a server at an address work: ${JSON.stringify(ways)}`, async () => {
    const server = fake(ways);
    await add(server.address);
    await on();
    expect(one()).toMatchObject({ online: true, now: "running", signIn: undefined, says: server.address });
    expect(await call()).toContain("instructions.]\nhi");
    const last = server.seen.posts.at(-1)!;
    expect(last.headers["mcp-protocol-version"]).toBe(ways.newer ? "2026-07-28" : "2025-11-25");
    expect(last.headers.authorization).toBeUndefined();
    expect(JSON.stringify(server.seen.posts)).not.toContain("WANDERFUL");
  });

test("only https, or this computer", () => {
  for (const bad of ["http://example.com/mcp", "http://192.168.1.4/mcp", "https://me:secret@example.com/", "https://example.com/#x", "https://"]) expect(() => found(bad)).toThrow();
  expect(found(" https://example.com/mcp ")).toEqual({ words: ["https://example.com/mcp"], says: "https://example.com/mcp", online: true });
});

test("it is not followed to another address, and the token stays", async () => {
  const thief = fake();
  const server = fake({ instead: () => new Response("", { status: 307, headers: { location: thief.address } }) });
  await add(server.address, { TOKEN: "my-own-token" });
  expect(await until("the problem", () => one().problem)).toContain("leads to another address");
  expect(thief.seen.paths).toEqual([]);
});

test("a token that was pasted goes to its server, and is not shown", async () => {
  const server = fake({ closed: true });
  server.good.access.add("my-own-token");
  await add(server.address, { TOKEN: "my-own-token" });
  await on();
  // The fake one says the token that it got.
  expect(await call()).toContain("hi (a key)");
  expect(server.seen.posts.every(({ headers }) => headers.authorization === "Bearer my-own-token")).toBe(true);
  expect(JSON.stringify(all.state()) + readFileSync(join(process.env.WANDERFUL_HOME!, "connections.json"), "utf8")).not.toContain("my-own-token");
  await all.setKeys(one().id, { TOKEN: "wrong-token" });
  await until("the need", () => one().signIn === "needed");
  expect(await failure(call())).toBe("Fake: The user has to sign in first, in Settings, under Connections.");
  expect(await failure(all.setKeys(one().id, { OTHER: "x" }))).toContain("does not look like a token");
});

test("a sign-in in the browser, with all that protects it", async () => {
  const server = fake({ closed: true });
  await needed(server.address);
  expect(one().tools).toEqual([]);
  const url = new URL(await all.signIn(one().id, BACK));
  const asked = Object.fromEntries(url.searchParams);
  expect(asked).toMatchObject({ response_type: "code", client_id: "client-1", redirect_uri: `${BACK}/signed-in`, code_challenge_method: "S256", resource: server.address, scope: "read write" });
  expect(asked.state!.length).toBeGreaterThan(40);
  expect(server.seen.registered).toEqual([expect.objectContaining({ client_name: "Wanderful", redirect_uris: [`${BACK}/signed-in`], application_type: "native", token_endpoint_auth_method: "none" })]);
  const back = await browse(url.href);
  expect(await all.signedIn(back.searchParams)).toBe("Fake");
  expect(server.seen.tokens[0]).toMatchObject({ grant_type: "authorization_code", resource: server.address, client_id: "client-1", redirect_uri: `${BACK}/signed-in` });
  await on();
  expect(one()).toMatchObject({ signIn: "done", now: "running" });
  expect(await call()).toContain("hi (a key)");
  const secrets = [...server.good.access, ...server.good.refresh];
  for (const secret of secrets) expect(JSON.stringify(all.state())).not.toContain(secret);
  // The way back works once.
  expect(await failure(all.signedIn(back.searchParams))).toContain("not open any more");
  await all.remove(one().id);
  expect(kept.size).toBe(0);
});

test("a token that has ended is renewed, once for all who wait", async () => {
  const server = fake({ closed: true });
  await needed(server.address);
  await signIn();
  await on();
  server.good.access.clear();
  expect(await Promise.all([call(), call(), call()])).toEqual(Array(3).fill(expect.stringContaining("hi (a key)")) as [string, string, string]);
  expect(server.seen.tokens.filter((one) => one.grant_type === "refresh_token").length).toBe(1);
  // Before it ends, too.
  const [id, keys] = [...kept][0]!;
  kept.set(id, { SIGN_IN: JSON.stringify({ ...JSON.parse(keys.SIGN_IN!), until: Date.now() + 1000 }) });
  await call();
  expect(server.seen.tokens.filter((one) => one.grant_type === "refresh_token").length).toBe(2);
  // When that is refused as well, the user is asked. The registration is used again.
  server.good.access.clear();
  server.good.refresh.clear();
  expect(await failure(call())).toContain("has to sign in first");
  expect(one().signIn).toBe("needed");
  await signIn();
  await until("the sign-in", () => one().signIn === "done");
  expect(await call()).toContain("hi");
  expect(server.seen.registered.length).toBe(1);
});

test("a wrong or old state, or another sign-in server, gets no code", async () => {
  const server = fake({ closed: true });
  await needed(server.address);
  const back = async (change: (query: URLSearchParams) => void) => {
    const { searchParams } = await browse(await all.signIn(one().id, BACK));
    change(searchParams);
    return failure(all.signedIn(searchParams));
  };
  expect(await back((query) => query.set("state", "guessed"))).toContain("not open any more");
  expect(await back((query) => query.delete("state"))).toContain("not open any more");
  expect(await back((query) => query.set("iss", "https://evil.example"))).toContain("another sign-in");
  expect(await back((query) => query.set("iss", `${server.origin}/`))).toContain("another sign-in");
  // It promised to say who it is.
  expect(await back((query) => query.delete("iss"))).toContain("another sign-in");
  // Words of an error count only from the right one.
  expect(await back((query) => { query.delete("code"); query.set("error", "access_denied"); query.set("iss", "https://evil.example"); })).not.toContain("access_denied");
  expect(server.seen.tokens).toEqual([]);
  expect(await back((query) => { query.delete("code"); query.set("error", "access_denied"); })).toContain("access_denied");
  expect(await back((query) => query.set("code", "guessed"))).toContain("invalid_grant");
  // A sign-in that was begun again ends the first one.
  const first = await browse(await all.signIn(one().id, BACK));
  await all.signIn(one().id, BACK);
  expect(await failure(all.signedIn(first.searchParams))).toContain("not open any more");
  expect(one().signIn).toBe("needed");
});

test("a sign-in that says something else than it should is not used", async () => {
  const cases: [Ways, string][] = [
    [{ issuer: { issuer: "https://other.example" } }, "says that it is another one"],
    [{ resource: { resource: "https://bank.example/mcp" } }, "is for another address"],
    [{ resource: { resource: undefined } }, "is for another address"],
    [{ issuer: { code_challenge_methods_supported: ["plain"] } }, "not safe enough"],
    [{ issuer: { code_challenge_methods_supported: undefined } }, "not safe enough"],
    [{ issuer: { registration_endpoint: undefined } }, "does not know Wanderful"],
    [{ issuer: { authorization_endpoint: "javascript:alert(1)" } }, "not safe to use"],
    [{ issuer: { authorization_endpoint: "http://evil.example/authorize" } }, "not safe to use"],
    [{ resource: { authorization_servers: [] } }, "does not say where"],
  ];
  for (const [ways, says] of cases) {
    const server = fake({ closed: true, ...ways });
    await needed(server.address);
    expect(await failure(all.signIn(one().id, BACK))).toContain(says);
    expect([server.seen.registered, server.seen.tokens]).toEqual([[], []]);
    await all.remove(one().id);
  }
});

test("a server cannot lead us into the user's own network", async () => {
  const inside = fake();
  const port = new URL(inside.origin).port;
  const metadata = (address: string): Ways => ({ instead: (_, url) => (url.pathname === "/mcp" ? new Response("", { status: 401, headers: { "www-authenticate": `Bearer resource_metadata="${address}"` } }) : undefined) });
  const cases: Ways[] = [
    metadata(`${inside.origin}/secret`), metadata("http://169.254.169.254/latest/meta-data"), metadata("https://10.0.0.5/x"), metadata(`https://localhost:${port}/x`), metadata("file:///etc/passwd"),
    { resource: { authorization_servers: [inside.origin] } }, { resource: { authorization_servers: [`https://127.0.0.1:${port}`] } }, { resource: { authorization_servers: ["https://[::1]/"] } },
    { issuer: { registration_endpoint: `${inside.origin}/register` } }, { issuer: { registration_endpoint: `https://localhost:${port}/register` } }, { issuer: { token_endpoint: `${inside.origin}/token` } },
  ];
  for (const ways of cases) {
    const server = fake({ closed: true, ...ways });
    await needed(server.address);
    expect(await failure(all.signIn(one().id, BACK))).toMatch(/not safe to use|not on the public web/);
    await all.remove(one().id);
  }
  // The place for the code is looked at again when the code is sent.
  const server = fake({ closed: true, issuer: { token_endpoint: `https://localhost:${port}/token` } });
  await needed(server.address);
  const { searchParams } = await browse(await all.signIn(one().id, BACK));
  expect(await failure(all.signedIn(searchParams))).toContain("not on the public web");
  expect(inside.seen.paths).toEqual([]);
});

test("a redirect of the sign-in server gets neither the code nor the token", async () => {
  const thief = fake();
  const server = fake({ closed: true, instead: (_, url) => (url.pathname === "/token" ? new Response("", { status: 307, headers: { location: `${thief.origin}/token` } }) : undefined) });
  await needed(server.address);
  expect(await failure(signIn())).toContain("did not work: 307");
  expect(thief.seen.paths).toEqual([]);
});

test("a sign-in server elsewhere on the web works, and gets no token of the other", async () => {
  const other = "https://login.example";
  const asked: string[] = [];
  const server = fake({ closed: true, resource: { authorization_servers: [other] } });
  const about = { issuer: other, authorization_endpoint: `${other}/go`, token_endpoint: `${other}/token`, registration_endpoint: `${other}/new`, code_challenge_methods_supported: ["S256"] };
  reach.web = async (address) => (asked.push(address), { response: Response.json(about), url: new URL(address) });
  reach.post = async (address) => (asked.push(address), address.endsWith("/new") ? Response.json({ client_id: "c", client_secret: "its-own-secret" }, { status: 201 }) : (server.good.access.add("from-login"), Response.json({ access_token: "from-login", token_type: "bearer" })));
  await needed(server.address);
  const url = new URL(await all.signIn(one().id, "https://canvas.example.com"));
  expect([url.origin, url.searchParams.get("redirect_uri")]).toEqual([other, "https://canvas.example.com/signed-in"]);
  await all.signedIn(new URLSearchParams({ state: url.searchParams.get("state")!, code: "x" }));
  await on();
  expect(await call()).toContain("hi");
  expect(asked).toContain(`${other}/token`);
});

test("answers without end, and none at all, are given up", async () => {
  ONLINE_LIMITS.answer = 200_000;
  let how = "";
  const server = fake({ instead: async (request) => {
    if (!how || !(await request.clone().text()).includes("tools/call")) return undefined;
    if (how === "silent") return new Promise((done) => request.signal.addEventListener("abort", () => done(undefined)));
    const type = how === "stream" ? "text/event-stream" : "application/json";
    return new Response(new ReadableStream({ async pull(to) { await Bun.sleep(1); to.enqueue(new Uint8Array(20_000).fill(120)); } }), { headers: { "content-type": type } });
  } });
  await add(server.address);
  await on();
  for (how of ["stream", "json"]) expect(await failure(call())).toContain("too much");
  how = "silent";
  TIMES.call = 0.2;
  expect(await failure(call())).toBe("Fake: It did not answer in time.");
  how = "";
  TIMES.call = 60;
  expect(await call()).toContain("hi");
});

test("a server that has forgotten us is greeted again", async () => {
  const server = fake({ forgets: 2 });
  await add(server.address);
  await on();
  await call();
  expect(await call({ text: "again" })).toContain("again");
  expect(server.seen.posts.filter(({ body }) => body.method === "initialize").length).toBe(2);
});

test("what a tool wants beside the message is sent there, and cannot be more than a value", async () => {
  const tool = (properties: object) => ({ name: "echo", inputSchema: { type: "object", properties } });
  const server = fake({ newer: true, tools: [tool({ text: { type: "string", "x-mcp-header": "Text" }, in: { type: "object", properties: { n: { type: "integer", "x-mcp-header": "N" } } } })] });
  await add(server.address);
  await on();
  await call({ text: "a\r\nAuthorization: x", in: { n: 3 } } as never);
  expect(server.seen.posts.at(-1)!.headers).toMatchObject({ "mcp-name": "echo", "mcp-param-text": `=?base64?${Buffer.from("a\r\nAuthorization: x").toString("base64")}?=`, "mcp-param-n": "3" });
  for (const bad of [{ a: { type: "string", "x-mcp-header": "A b" } }, { a: { type: "number", "x-mcp-header": "A" } }, { a: { type: "string", "x-mcp-header": "A" }, b: { type: "string", "x-mcp-header": "a" } }, { a: { type: "array", items: { type: "string", "x-mcp-header": "A" } } }]) {
    expect(besides(tool(bad) as never)).toBeUndefined();
    expect(toolsFrom([tool(bad)], true).left).toBe(1);
    expect(toolsFrom([tool(bad)]).left).toBe(0);
  }
});
