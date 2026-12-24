import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../src/engine/checker.ts";
import { ModelAccess, smallOf } from "../src/engine/models.ts";
import { PROVIDERS } from "../src/engine/providers.ts";

const homes: string[] = [];
let home: string;
let kept: Map<string, unknown>;
/** Every request to check a key, and what it is answered with. */
let asked: { url: string; init: RequestInit }[];
let answer: () => Response;
beforeEach(() => {
  homes.push((home = mkdtempSync(join(tmpdir(), "wanderful-providers-"))));
  kept = new Map();
  asked = [];
  answer = () => Response.json({ data: [] });
});
afterAll(() => homes.forEach((one) => rmSync(one, { recursive: true, force: true })));

const open = () => ModelAccess.open(home, { setting: async <T>(key: string) => kept.get(key) as T | undefined, set: async (key, value) => void kept.set(key, value) },
  (async (url: string, init: RequestInit) => { asked.push({ url, init }); return answer(); }) as unknown as typeof fetch);
const stateOf = async (access: ModelAccess, id: string) => (await access.state()).signIn.providers.find((one) => one.id === id)!;
const stored = () => JSON.parse(readFileSync(join(home, "auth.json"), "utf8"));

test("every provider has a short list, a first model, and the small one that it names", async () => {
  const access = await open();
  for (const { id } of PROVIDERS) await access.setKey(id, "not-a-real-key");
  const { models, small } = await access.state();
  const main = (id: string) => models.filter((model) => model.provider === id && model.main).map((model) => model.modelId);
  for (const { id, first, small: helper, families } of PROVIDERS) {
    expect(main(id).length).toBeWithin(1, 11);
    expect(main(id).every((model) => families.test(model))).toBeTrue();
    expect(main(id).some((model) => first.test(model))).toBeTrue();
    expect(small[id] !== undefined).toBe(helper !== undefined);
  }
  // The rest is there on request.
  expect(models.filter((model) => model.provider === "openrouter").length).toBeGreaterThan(200);
  expect([small.openrouter, small.google, small.xai]).toEqual(["~openai/gpt-luna-latest", "gemini-3.5-flash-lite", undefined]);
  expect(smallOf(access.models, "local")).toBeUndefined();
  expect(models.find((model) => model.provider === "anthropic")!.from).toBe("Claude");
});

test("with one sign-in, the first conversation gets its middle model", async () => {
  for (const [id, model] of [["openrouter", "~anthropic/claude-sonnet-latest"], ["groq", "openai/gpt-oss-120b"], ["google", "gemini-4-neon"], ["xai", "grok-4.7"], ["opencode-go", "kimi-k3.1-pro"], ["kimi-coding", "k3.1-pro"], ["minimax", "MiniMax-M4"]] as const) {
    const access = await open();
    await access.setKey(id, "not-a-real-key");
    expect((await access.state()).suggested).toEqual({ provider: id, modelId: model });
    await access.signOut(id);
  }
});

test("sign-ins from before go on as they were", async () => {
  writeFileSync(join(home, "auth.json"), JSON.stringify({ openai: { type: "oauth", access: "a", refresh: "r", expires: Date.now() + 3_600_000 }, anthropic: { type: "api_key", key: "old" } }));
  kept.set("model", { provider: "anthropic", modelId: "claude-opus-5", thinking: "high" });
  kept.set("summaries", { on: true, models: { anthropic: "claude-opus-5" } });
  const access = await open();
  const { signIn, suggested, helpers, models } = await access.state();
  expect(signIn.providers.filter((one) => one.in).map((one) => [one.id, one.in])).toEqual([["openai", "browser"], ["anthropic", "key"]]);
  expect(suggested).toEqual({ provider: "anthropic", modelId: "claude-opus-5", thinking: "high" });
  expect(helpers).toEqual({ on: true });
  expect([...new Set(models.map((model) => model.provider))]).toEqual(["openai", "anthropic"]);
  expect(asked).toEqual([]);
});

test("a wrong key is refused, and one that nobody could check is kept and says so", async () => {
  const access = await open();
  const wrong: [string, () => Response][] = [
    ["openrouter", () => Response.json({ error: { message: "User not found." } }, { status: 401 })],
    ["google", () => Response.json({ error: { message: "API key not valid.", details: [{ reason: "API_KEY_INVALID" }] } }, { status: 400 })],
    ["xai", () => Response.json({ error: "Incorrect API key provided." }, { status: 400 })],
  ];
  for (const [id, said] of wrong) {
    answer = said;
    const error = await access.setKey(id, "secret-key").catch((error: Error) => error.message);
    expect(error).toContain("does not accept this key");
    expect(error).not.toContain("secret-key");
    expect((await stateOf(access, id)).in).toBeUndefined();
  }
  // A key that may not list models is still a key, and a missing network says nothing about it.
  for (const said of [() => new Response("", { status: 403 }), () => new Response("", { status: 503 }), () => { throw new Error("no network"); }]) {
    answer = said;
    await access.setKey("openai", "secret-key");
    expect(await stateOf(access, "openai")).toMatchObject({ in: "key", unchecked: true });
  }
  answer = () => Response.json({});
  await access.setKey("openai", " secret-key\n");
  expect((await stateOf(access, "openai")).unchecked).toBeUndefined();
  expect(stored()).toEqual({ openai: { type: "api_key", key: "secret-key" } });
  expect(JSON.stringify(await access.state())).not.toContain("secret-key");
  for (const input of [" ", "two words", "kéy"]) await expect(access.setKey("google", input)).rejects.toThrow();
  await expect(access.setKey("mistral", "secret-key")).rejects.toThrow("Unknown sign-in");
});

test("a key goes only to its own provider, in a header", async () => {
  const access = await open();
  const own = { openai: "api.openai.com", anthropic: "api.anthropic.com", openrouter: "openrouter.ai", groq: "api.groq.com", google: "generativelanguage.googleapis.com", xai: "api.x.ai", "opencode-go": "opencode.ai", "kimi-coding": "api.kimi.ai", minimax: "api.minimax.io" };
  for (const [id, host] of Object.entries(own)) {
    await access.setKey(id, `key-of-${id}`);
    const { url, init } = asked.pop()!;
    expect(new URL(url).host).toBe(host);
    expect(url).not.toContain("key-of");
    expect([JSON.stringify(init.headers).includes(`key-of-${id}`), init.redirect]).toEqual([true, "error"]);
  }
});

test("only those that allow it, and Grok as an experiment, have a sign-in through the browser", async () => {
  const access = await open();
  // xAI neither allows nor forbids it in writing, and its people wrote it for other apps. The note says so to the user.
  expect(PROVIDERS.filter((one) => one.browser).map((one) => one.id)).toEqual(["openai", "openrouter", "xai"]);
  expect(PROVIDERS.find((one) => one.id === "xai")!.note).toContain("experiment");
  for (const id of ["anthropic", "google", "github-copilot"]) await expect(access.signInByBrowser(id)).rejects.toThrow("needs an API key");
});

test("the sign-in of OpenRouter waits on this computer, and its key is used like a pasted one", async () => {
  const real = globalThis.fetch;
  const sent: unknown[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url) !== "https://openrouter.ai/api/v1/auth/keys") return real(url, init);
    sent.push(JSON.parse(String(init!.body)));
    return Response.json({ key: "made-for-us" });
  }) as typeof fetch;
  try {
    const access = await open();
    const page = new URL(await access.signInByBrowser("openrouter"));
    expect([page.origin + page.pathname, page.searchParams.get("code_challenge_method")]).toEqual(["https://openrouter.ai/auth", "S256"]);
    expect((await access.state()).signIn.pending).toEqual({ provider: "openrouter", url: page.href });
    const back = new URL(page.searchParams.get("callback_url")!);
    expect(back.hostname).toBe("127.0.0.1");
    back.searchParams.set("code", "one-time");
    await real(back);
    for (let tries = 0; tries < 100 && (await access.state()).signIn.pending; tries++) await Bun.sleep(10);
    expect(sent).toMatchObject([{ code: "one-time" }]);
    expect((await stateOf(access, "openrouter")).in).toBe("browser");
    expect((await access.models.getAuth("openrouter"))?.auth.apiKey).toBe("made-for-us");
  } finally {
    globalThis.fetch = real;
  }
});

test("models answer, think and get tools and pictures through each new provider", async () => {
  const seen: { path: string; headers: Headers; body: any }[] = [];
  const line = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (request) => {
    const { pathname } = new URL(request.url);
    seen.push({ path: pathname, headers: request.headers, body: await request.json() });
    const call = { type: "function_call", id: "fc_1", call_id: "1", name: "look", arguments: '{"at":"it"}' };
    const said = pathname.endsWith("/responses")
      ? line({ type: "response.output_item.added", output_index: 0, item: { ...call, arguments: "" } }) + line({ type: "response.output_item.done", output_index: 0, item: call })
        + line({ type: "response.completed", response: { id: "r", status: "completed", output: [call], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } })
      : pathname.includes("streamGenerateContent")
      ? line({ candidates: [{ content: { role: "model", parts: [{ functionCall: { id: "1", name: "look", args: { at: "it" } } }] }, finishReason: "STOP" }] })
      : line({ id: "1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "1", type: "function", function: { name: "look", arguments: '{"at":"it"}' } }] }, finish_reason: null }] })
        + line({ id: "1", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] }) + "data: [DONE]\n\n";
    return new Response(said, { headers: { "content-type": "text/event-stream" } });
  } });
  try {
    const access = await open();
    const context = {
      messages: [{ role: "user" as const, timestamp: 0, content: [{ type: "text" as const, text: "hi" }, { type: "image" as const, data: "aGk=", mimeType: "image/png" }] }],
      tools: [{ name: "look", description: "Looks.", parameters: { type: "object", properties: { at: { type: "string" } }, required: ["at"] } }],
    };
    for (const [id, name] of [["openrouter", "~openai/gpt-sol-latest"], ["groq", "qwen/qwen3.8-27b"], ["google", "gemini-4-neon"], ["xai", "grok-4.7"]] as const) {
      await access.setKey(id, `key-of-${id}`);
      const model = { ...access.models.getModel(id, name)!, baseUrl: `http://127.0.0.1:${server.port}` };
      const answer = await access.models.completeSimple(model, context as never, { reasoning: "high" });
      expect(answer.content).toMatchObject([{ type: "toolCall", name: "look", arguments: { at: "it" } }]);
      const { headers, body } = seen.pop()!;
      expect(JSON.stringify([...headers])).toContain(`key-of-${id}`);
      expect(JSON.stringify(body)).toContain("aGk=");
      expect(JSON.stringify(body).toLowerCase()).toContain('"high"');
    }
  } finally {
    await server.stop(true);
  }
});

test("a key of Groq that was given for sound is that of the account, and goes with it", async () => {
  writeFileSync(join(home, "auth.json"), JSON.stringify({ openai: { type: "oauth", access: "a", refresh: "r", expires: Date.now() + 3_600_000 }, "service:api.groq.com": { type: "api_key", key: "for-sound" }, "service:api.openai.com": { type: "api_key", key: "paid" } }));
  const access = await open();
  expect((await stateOf(access, "groq")).in).toBe("key");
  expect((await access.state()).models.some((one) => one.provider === "groq" && one.main)).toBe(true);
  expect([await access.serviceKey("api.groq.com"), await access.serviceKey("api.openai.com")]).toEqual(["for-sound", "paid"]);
  // The sign-in with ChatGPT stays what chats use, and nothing is asked again.
  expect([(await stateOf(access, "openai")).in, asked]).toEqual(["browser", []]);
  // No more sound is no reason to end the chats.
  await access.setServiceKey("api.groq.com", undefined);
  expect((await stateOf(access, "groq")).in).toBe("key");
  await access.setKey("groq", "newer");
  expect(await access.serviceKey("api.groq.com")).toBe("newer");
  await access.signOut("groq");
  expect([(await stateOf(access, "groq")).in, await access.serviceKey("api.groq.com")]).toEqual([undefined, undefined]);
  expect(Object.keys(stored())).toEqual(["openai", "service:api.openai.com"]);
});

test("of a long list only what is picked is offered, and a picked one that is gone stays", async () => {
  const access = await open();
  await access.setKey("openrouter", "not-a-real-key");
  const offered = async () => (await access.state()).models.filter((one) => !one.unpicked).map((one) => one.modelId);
  const first = await offered();
  expect(first).toContain("~anthropic/claude-sonnet-latest");
  expect((await access.state()).picked.openrouter!.toSorted()).toEqual(first.toSorted());
  const other = (await access.state()).models.find((one) => one.unpicked)!.modelId;
  await access.setPicked("openrouter", [other, "nobody/knows-it"]);
  expect([await offered(), (await access.state()).picked]).toEqual([[other], { openrouter: [other] }]);
  // As after an update of the list.
  kept.set("picked", { openrouter: [other, "gone/model"] });
  expect([await offered(), (await access.state()).picked.openrouter]).toEqual([[other], [other, "gone/model"]]);
  await access.setPicked("openrouter", ["gone/model"]);
  expect((await access.state()).picked.openrouter).toEqual(["gone/model"]);
  // One that is in use goes on working.
  await access.setStart({ provider: "openrouter", modelId: other });
  expect((await access.state()).start?.modelId).toBe(other);
  await expect(access.setPicked("openai", [])).rejects.toThrow("no list");
});

test("one model for all summaries or for judging can be anybody's, and nothing takes the place of one that is gone", async () => {
  const access = await open();
  await access.setKey("groq", "not-a-real-key");
  const all = { provider: "groq", modelId: "openai/gpt-oss-20b", thinking: "low" as const };
  await access.setHelpers({ on: true, all, judge: all });
  expect((await access.state()).helpers).toMatchObject({ all, judge: all });
  const gone = { provider: "plugin:mine/small", modelId: "tiny" };
  await expect(access.setHelpers({ on: true, all: gone })).rejects.toThrow("not available");
  kept.set("summaries", { on: true, models: {}, all: gone, judge: gone });
  await access.setHelpers({ on: false, all: gone, judge: gone });
  expect((await access.state()).helpers).toMatchObject({ all: gone, judge: gone });
  const judged = await check(access.models, { model: { provider: "groq", modelId: "openai/gpt-oss-120b" }, all: gone, root: "/", questions: [], refused: [], command: "ls" }, undefined);
  expect(judged).toEqual({ allow: false, why: "tiny, which judges all commands, is not there." });
});

test("a plan that is open to other apps is told who asks, and gets a conversation with every request", async () => {
  const seen: Headers[] = [];
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => { seen.push(request.headers); return new Response("no", { status: 400 }); } });
  try {
    const access = await open();
    const context = { messages: [{ role: "user" as const, timestamp: 0, content: "hi" }] };
    for (const [id, name] of [["opencode-go", "kimi-k3.1-pro"], ["opencode-go", "qwen4-max"], ["kimi-coding", "k3.1-pro"], ["minimax", "MiniMax-M4"]] as const) {
      await access.setKey(id, "a-key");
      const model = access.models.getModel(id, name)!;
      expect(new URL(model.baseUrl).host).toBe(new URL(PROVIDERS.find((one) => one.id === id)!.check.address).host);
      for (const sessionId of [undefined, "one-conversation"]) {
        await access.models.completeSimple({ ...model, baseUrl: `http://127.0.0.1:${server.port}` }, context as never, { sessionId, maxRetries: 0 }).catch(() => {});
        const headers = seen.pop()!;
        expect([name, headers.get("user-agent")]).toEqual([name, "wanderful/0"]);
        if (id === "opencode-go") expect(headers.get("x-opencode-session")).toEqual(sessionId ?? expect.stringMatching(/^[0-9a-f-]{36}$/));
      }
    }
  } finally {
    await server.stop(true);
  }
});

test("the sign-in with Grok says the name of Wanderful, shows a code, and is kept", async () => {
  const real = globalThis.fetch;
  const sent: { url: string; fields: Record<string, string> }[] = [];
  let approved = false;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), fields: Object.fromEntries(init.body as URLSearchParams) });
    if (String(url).endsWith("/device/code")) return Response.json({ device_code: "d", user_code: "ABCD-1234", verification_uri: "https://accounts.x.ai/device", interval: 0.01, expires_in: 60 });
    return approved ? Response.json({ access_token: "a", refresh_token: "r", expires_in: 3600 }) : Response.json({ error: "authorization_pending" }, { status: 400 });
  }) as unknown as typeof fetch;
  try {
    const access = await open();
    expect(await access.signInByBrowser("xai")).toBe("https://accounts.x.ai/device");
    expect((await access.state()).signIn.pending).toMatchObject({ provider: "xai", code: "ABCD-1234" });
    await Bun.sleep(40);
    expect((await stateOf(access, "xai")).in).toBeUndefined();
    approved = true;
    for (let i = 0; i < 100 && !(await stateOf(access, "xai")).in; i++) await Bun.sleep(10);
    expect((await stateOf(access, "xai")).in).toBe("browser");
    expect(stored().xai).toMatchObject({ type: "oauth", access: "a", refresh: "r" });
    expect(sent[0]!.fields.referrer).toBe("wanderful");
    expect(sent.every(({ url }) => new URL(url).host === "auth.x.ai")).toBeTrue();
    expect(access.models.getModel("xai", "grok-4.7")!.headers).toMatchObject({ "User-Agent": "wanderful/0" });
  } finally {
    globalThis.fetch = real;
  }
});

test("on a server, a sign-in takes the address that the browser ended at, and elsewhere it asks for none", async () => {
  const access = await open();
  await access.signInByBrowser("openai");
  expect((await access.state()).signIn.pending).toMatchObject({ provider: "openai", paste: undefined });
  expect(() => access.pasteSignIn("openai", "http://127.0.0.1:1455/auth/callback")).toThrow("Start it again");
  // The library waits at one port for the browser, so the first one has to be over.
  (access as unknown as { pending: { cancel: AbortController } }).pending.cancel.abort();
  await Bun.sleep(50);
  process.env.WANDERFUL_LISTEN = "0.0.0.0";
  try {
    await access.signInByBrowser("openai");
    expect((await access.state()).signIn.pending).toMatchObject({ provider: "openai", paste: true });
    expect(() => access.pasteSignIn("openrouter", "x")).toThrow("Start it again");
    access.pasteSignIn("openai", "http://127.0.0.1:1455/auth/callback?code=c&state=another");
    for (let i = 0; i < 50 && !(await access.state()).signIn.failed; i++) await Bun.sleep(20);
    const { pending, failed } = (await access.state()).signIn;
    expect(pending).toBeUndefined();
    expect(failed).toMatch(/state/i);
  } finally {
    delete process.env.WANDERFUL_LISTEN;
  }
});
