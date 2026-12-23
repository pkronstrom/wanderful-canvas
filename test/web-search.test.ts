import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import type { Models } from "@earendil-works/pi-ai";
import { MAX_QUERY, searchesThrough, searchWeb, type Through } from "../src/engine/websearch.ts";
import { Project } from "../src/runs.ts";
import { folders, openProject } from "./helpers.ts";

let base: string, p: Awaited<ReturnType<typeof openProject>>, through: Through;
const asked: string[] = [];
const never = Project.web;
beforeEach(async () => {
  asked.length = 0;
  Project.web = { through: async () => through, search: async (_models, question) => { asked.push(question); return `Found: ${question}`; } };
  ({ base } = folders());
  p = await openProject(base);
});
afterEach(async () => {
  Project.web = never;
  await p.project.close();
  rmSync(base, { recursive: true, force: true });
});

test("a conversation with OpenAI searches without asking", async () => {
  through = "own";
  await p.do(["web_search", { question: "Newest Bun?" }]);
  await p.ended();
  expect([asked, p.tools()[0]!.subject, p.tools()[0]!.output]).toEqual([["Newest Bun?"], "Newest Bun?", "Found: Newest Bun?"]);
});

test("one with another model asks once, because OpenAI gets the question", async () => {
  through = "other";
  await p.do(["web_search", { question: "one" }]);
  const first = await p.asked();
  expect([asked, first.ask!.reason]).toEqual([[], "Search the web through OpenAI in this conversation. OpenAI gets the questions"]);
  await p.project.decide(p.id, first.ask!.action, first.ask!.key, true, false);
  await p.ended();
  await p.do(["web_search", { question: "two" }]);
  await p.ended();
  expect(asked).toEqual(["one", "two"]);
});

test("nothing is sent after a no, without a sign-in, or when the question could carry a file", async () => {
  through = "other";
  await p.do(["web_search", { question: "one" }]);
  const { ask } = await p.asked();
  await p.project.decide(p.id, ask!.action, ask!.key, false, false);
  await p.ended();
  through = undefined;
  await p.do(["web_search", { question: "one" }]);
  await p.ended();
  expect(p.tools()[0]!.output).toContain("needs a sign-in");
  through = "own";
  await p.do(["web_search", { question: "x".repeat(MAX_QUERY + 1) }]);
  await p.ended();
  expect([p.tools()[0]!.state, asked]).toEqual(["refused", []]);
});

/** Only what a search uses of the models. */
const models = (answer: object, signedIn = true) => {
  const seen: { payload?: Record<string, unknown> } = {};
  const all = [{ id: "gpt-6-luna", provider: "openai", reasoning: true }];
  return { seen, models: {
    getModels: (provider: string) => (provider === "openai" ? all : []),
    checkAuth: async () => (signedIn ? {} : undefined),
    completeSimple: async (_model: unknown, _context: unknown, options: { onPayload(payload: unknown): Record<string, unknown>; onProviderStreamEvent(event: unknown): void }) => {
      seen.payload = options.onPayload({ model: "gpt-6-luna", store: false });
      for (const url of ["https://a.example/x?utm_source=openai", "https://b.example/?id=1&utm_source=openai"]) options.onProviderStreamEvent({ type: "response.output_text.annotation.added", annotation: { type: "url_citation", title: "T", url } });
      return { stopReason: "stop", content: [], ...answer };
    },
  } as unknown as Models };
};

test("only pages that OpenAI has already are looked at, and every page used is named", async () => {
  const { seen, models: some } = models({ content: [{ type: "text", text: "It is 5 ([a](https://a.example/x?utm_source=openai))." }] });
  expect(await searchWeb(some, "q", undefined)).toBe("It is 5 ([a](https://a.example/x)).\n\nAlso used:\n- T: https://b.example/?id=1");
  expect(seen.payload).toEqual({ model: "gpt-6-luna", store: false, tools: [{ type: "web_search", external_web_access: false }] });
  await expect(searchWeb(models({ stopReason: "error", errorMessage: "limit" }).models, "q", undefined)).rejects.toThrow("limit");
  await expect(searchWeb(models({}).models, "q", undefined)).rejects.toThrow("nothing");
  expect([await searchesThrough(some, "openai"), await searchesThrough(some, "local"), await searchesThrough(models({}, false).models, "openai")]).toEqual(["own", "other", undefined]);
});

test("a report that is cut still names every page, also those that only the cut part named", async () => {
  const text = `Short ([a](https://a.example/x)). ${"word ".repeat(5000)} See [b](https://b.example/?id=1) and [c](https://c.example/deep).`;
  const found = await searchWeb(models({ content: [{ type: "text", text }] }).models, "q", undefined);
  expect(found).toContain("[Cut here.");
  expect(found.split("Also used:")[1]).toBe("\n- T: https://b.example/?id=1\n- https://c.example/deep: https://c.example/deep");
});
