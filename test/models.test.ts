import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { helperReasoning, ModelAccess, shortList } from "../src/engine/models.ts";
import type { ModelRef } from "../src/shared.ts";
import { folders, openProject } from "./helpers.ts";

let base: string;
beforeEach(() => void ({ base } = folders()));
afterEach(() => rmSync(base, { recursive: true, force: true }));

test("the short list has the newest of each family", () => {
  const openai = ["gpt-4o", "gpt-5.6-luna", "gpt-6-luna", "gpt-6-luna-healthcare", "gpt-6.1-sol", "gpt-6.2-sol", "gpt-6.10-astra", "gpt-6.3-astra", "gpt-6.1-terra"];
  const claude = ["claude-opus-4-8", "claude-opus-5", "claude-opus-5-6", "claude-haiku-4-5-20251001", "claude-haiku-4-5"];
  const list = [...openai.map((modelId) => ({ provider: "openai", modelId })), ...claude.map((modelId) => ({ provider: "anthropic", modelId })), { provider: "local", modelId: "mine" }];
  expect([...shortList(list)].sort()).toEqual(["anthropic/claude-haiku-4-5", "anthropic/claude-opus-5-6", "local/mine", "openai/gpt-6-luna", "openai/gpt-6.10-astra", "openai/gpt-6.2-sol"]);
});

test("a new sign-in suggests the middle model, later the last one used", async () => {
  const kept = new Map<string, unknown>();
  const access = await ModelAccess.open(join(base, "home"), { setting: async <T>(key: string) => kept.get(key) as T | undefined, set: async (key, value) => void kept.set(key, value) }, (async () => Response.json({})) as unknown as typeof fetch);
  expect((await access.state()).suggested).toBeUndefined();
  await access.setKey("openai", "not-a-real-key");
  const { suggested, models } = await access.state();
  expect(suggested?.modelId).toEndWith("-sol");
  expect(models.filter((model) => model.main)).toHaveLength(3);
  kept.set("model", { provider: "openai", modelId: "gpt-4o", thinking: "off" });
  expect((await access.state()).suggested?.modelId).toBe("gpt-4o");
  // What the user chose for new ones goes before the last one used, but only while it can be used.
  await access.setStart({ provider: "openai", modelId: "gpt-4.1" });
  expect(await access.state()).toMatchObject({ start: { modelId: "gpt-4.1" }, suggested: { modelId: "gpt-4.1" } });
  await access.setStart({ provider: "anthropic", modelId: "claude-opus-5-6" });
  expect(await access.state()).toMatchObject({ start: undefined, suggested: { modelId: "gpt-4o" } });
  await access.setStart(undefined);
  expect((await access.state()).start).toBeUndefined();
});

test("the model is asked to think, a branch keeps the level, and old conversations get one", async () => {
  // A fake model that can think, and what it was asked for.
  const thinking = (p: Awaited<ReturnType<typeof openProject>>) => {
    const model = p.fake.models.getModel("faux", "faux-1")! as { reasoning: boolean };
    model.reasoning = true;
  };
  const asked = async (p: Awaited<ReturnType<typeof openProject>>, of: string) => {
    const db = (p.project as unknown as { engine: { get(id: number): { agent(context: unknown): Promise<{ thinkingLevel: string }> } }; conversations: Map<string, { engineId: number }> });
    const { BACKGROUND_CONTEXT } = await import("@earendil-works/chord/context");
    return (await db.engine.get(db.conversations.get(of)!.engineId).agent(BACKGROUND_CONTEXT)).thinkingLevel;
  };
  const p = await openProject(base);
  thinking(p);
  const model: ModelRef = { provider: "faux", modelId: "faux-1" };
  expect(await p.project.setModel(p.id, model)).toEqual({ ...model, thinking: "medium" });
  expect(await asked(p, p.id)).toBe("medium");
  await p.project.setModel(p.id, { ...model, thinking: "high" });
  await p.ask("one");
  await p.ended();
  await p.project.branch({ id: "b", from: p.last().id, questionId: "b1", question: "two" });
  expect(await asked(p, "b")).toBe("high");
  expect(p.view("b").conversation.model?.thinking).toBe("high");
  // As stored before there were levels.
  const inside = p.project as unknown as { db: { setModel(id: string, model: ModelRef): Promise<unknown> } };
  await p.until("the end", () => p.view("b").exchanges[0]?.closed);
  await inside.db.setModel(p.id, model);
  await inside.db.setModel("b", model);
  await p.project.remove("b");
  await p.project.close();
  const again = await openProject(base);
  expect(again.view().conversation.model?.thinking).toBe("off"); // this fake cannot think
  await again.project.close();
});

test("a local model is asked to think or not through its chat template", async () => {
  const asked: { enable_thinking?: boolean }[] = [];
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (request) => {
    if (request.url.endsWith("/models")) return Response.json({ data: [{ id: "qwen" }] });
    asked.push(((await request.json()) as { chat_template_kwargs: { enable_thinking: boolean } }).chat_template_kwargs);
    const chunk = (delta: object, finish_reason: string | null) => `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    return new Response(chunk({ role: "assistant", content: "hi" }, null) + chunk({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  } });
  const home = mkdtempSync(join(tmpdir(), "wanderful-local-"));
  const kept = new Map<string, unknown>();
  const access = await ModelAccess.open(home, { setting: async <T>(key: string) => kept.get(key) as T | undefined, set: async (key, value) => void kept.set(key, value) });
  await access.connectLocal(`http://127.0.0.1:${server.port}/v1`);
  expect((await access.state()).models.map((model) => model.levels)).toEqual([["off", "medium"]]);
  const model = access.models.getModel("local", "qwen")!;
  const said = { messages: [{ role: "user" as const, content: "hi", timestamp: 0 }] };
  const answers = [await access.models.completeSimple(model, said, { reasoning: "medium" }), await access.models.completeSimple(model, said, {})];
  expect(answers.map((answer) => answer.stopReason)).toEqual(["stop", "stop"]);
  expect(asked.map((one) => one.enable_thinking)).toEqual([true, false]);
  await access.setHelpers({ on: true, models: { local: "qwen", openai: "gone" }, check: { local: "qwen", openai: "gone" }, search: "gone", levels: { check: { local: "medium" } } });
  expect((await access.state()).helpers).toEqual({ on: true, models: { local: "qwen" }, check: { local: "qwen" }, search: undefined, levels: { check: { local: "medium" } }, words: undefined });
  // The original instructions are not kept as the user's own, so a better one in a later version counts.
  const { words } = await access.state();
  for (const [given, kept] of [["Mine", "Mine"], [` ${words}\n`, undefined], [" ", undefined]] as const) {
    await access.setHelpers({ on: true, models: {}, words: given });
    expect((await access.state()).helpers.words).toBe(kept);
  }
  // A local one helps without thinking, unless the user wants it.
  expect((await access.state()).models[0]!.helps).toBe("off");
  expect([helperReasoning(model), helperReasoning(model, "medium"), helperReasoning(model, "high")]).toEqual([undefined, "medium", "medium"]);
  await server.stop(true);
  rmSync(home, { recursive: true, force: true });
});
