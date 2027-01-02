import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai";
import { clampThinkingLevel } from "@earendil-works/pi-ai/models";
import {
  AgentDoc,
  AssistantEntry,
  type Conversation,
  type ConversationId,
  CompactionEntry,
  createRegistry,
  type EntryId,
  type EntryRecord,
  Harness,
  type LiveState,
  ProviderDoc,
  type TaskId,
  UserEntry,
} from "@earendil-works/pi-durable";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import engineInfo from "@earendil-works/pi-durable/package.json" with { type: "json" };
import { SqliteStorage } from "@earendil-works/pi-durable/storage/sqlite";
import type { ExchangeState, ModelRef, Part, Tokens } from "../shared.ts";
import type { Content } from "../items.ts";
import { reading, realPath } from "../tools/rules.ts";
import { connectedTools } from "./connected.ts";
import { toModel, toParts, toTokens } from "./parts.ts";
import type { SqliteDatabase } from "./sqlite.ts";
import { Answer, Decision, GoOn, HOLD, Look, type ToolHost, wanderfulTools } from "./tools.ts";

export const ENGINE_VERSION: string = engineInfo.version;

/** How one attempt at a question ended. */
export type Outcome = {
  state: Extract<ExchangeState, "finished" | "failed" | "stopped">;
  parts: Part[];
  tokens?: Tokens;
  model?: ModelRef;
  error?: string;
  firstEntry?: number;
  lastEntry?: number;
};

/** What a running attempt looks like right now. */
export type Live = { conversationId: number; runId: string; state: "running" | "waiting" | "held"; parts: Part[] };

type Options = {
  db: SqliteDatabase;
  models: Models;
  tools: ToolHost;
  onLive(live: Live): void;
  onProblem(message: string): void;
  /** The engine gave up, for example because the disk is full. Opening it again continues where it was. */
  onFailed(): void;
};

/** The project's instruction file, if the reading rules allow it, and then `more`. */
export function projectInstructions(root: string, more = ""): { text: string; hash: string } {
  let file = "";
  for (const name of ["AGENTS.md", "CLAUDE.md"]) {
    const path = join(root, name);
    if (existsSync(path) && reading(root, realPath(path)) === "allowed") {
      file = `\n\nThe project's own instructions, from ${name}:\n\n${readFileSync(path, "utf8").slice(0, 60_000)}`;
      break;
    }
  }
  const text = `Project folder: ${root}${file}${more}`;
  return { text, hash: hashOf(text) };
}

const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");

/** What the engine stores for a model. Its own default is no thinking at all. */
const agentOf = (model: ModelRef | undefined) =>
  model && { model: { provider: model.provider, modelId: model.modelId }, thinkingLevel: model.thinking ?? "medium" };

/** The only door to pi-durable. One per open project. */
export class Engine {
  private harness!: Harness;
  private conversations = new Map<number, Conversation>();
  private states = new Map<number, { entries: readonly EntryRecord[]; live?: LiveState }>();
  /** Which of our runs a submission of the engine belongs to. */
  private runs = new Map<number, string>();
  /** Conversations waiting for "Continue" or "End here", with the task that waits. */
  private holds = new Map<number, TaskId>();
  private queue = new Map<number, Promise<void>>();
  private closing = false;
  private unwatch = () => {};

  private constructor(private options: Options) {}

  static async open(options: Options): Promise<Engine> {
    const engine = new Engine(options);
    const { root } = options.tools;
    const registry = createRegistry();
    registry.install(wanderfulTools(options.tools, (id) => engine.publish(id)));
    const { connections } = options.tools;
    if (connections) {
      const install = () => registry.install(connectedTools(connections));
      install();
      engine.unwatch = connections.watch(install);
    }
    engine.harness = await Harness.open(
      await SqliteStorage.open(options.db, { prefix: "pi_" }),
      {
        models: options.models,
        registry,
        env: () => new NodeExecutionEnv({ cwd: root }),
        identity: { attribution: null, client: "wanderful" },
        settings: { afterFailedRun: "withdraw" },
        onReport: (report) => options.onProblem(`${report.kind}: ${report.error instanceof Error ? report.error.message : report.error}`),
      },
      context,
    );
    void engine.harness.closed.then((end) => {
      if (end.kind === "failed") options.onFailed();
    });
    const graph = await engine.harness.watchTaskGraph(context);
    const readHolds = (tasks: typeof graph.value.tasks) => {
      const before = [...engine.holds.keys()];
      engine.holds.clear();
      for (const node of Object.values(tasks))
        if (node.kind === HOLD && node.state.status === "sleeping") engine.holds.set(node.conversationId, node.id);
      for (const id of new Set([...before, ...engine.holds.keys()])) engine.publish(id);
    };
    readHolds(graph.value.tasks);
    graph.start(async (call) => {
      if (call.kind === "value") readHolds(call.value.tasks);
    });
    return engine;
  }

  /** The model with a thinking level it really has: the wanted one, or medium, or the nearest. */
  complete(model: ModelRef): ModelRef {
    const known = this.options.models.getModel(model.provider, model.modelId);
    return known ? { ...model, thinking: clampThinkingLevel(known, model.thinking ?? "medium") } : model;
  }

  /** Whether a model can look at pictures. */
  sees(model: ModelRef): boolean {
    return this.options.models.getModel(model.provider, model.modelId)?.input.includes("image") ?? false;
  }

  async create(model: ModelRef | undefined, instructions: string): Promise<number> {
    const conversation = await this.harness.createConversation(
      { ownership: { kind: "ownerless" }, agent: { ...agentOf(model), instructions } },
      context,
    );
    await this.track(conversation.id);
    return conversation.id;
  }

  /**
   * A new conversation that knows everything up to `lastEntry` and nothing after it. It keeps the instructions that
   * were in use there, and the parent's provider session id: without that, providers charge the shared history in full.
   */
  async fork(id: number, lastEntry: number, model: ModelRef | undefined): Promise<{ id: number; instructionsHash: string }> {
    const parent = this.get(id);
    const provider = await this.harness.snapshot(ProviderDoc, parent.id, context);
    const child = await parent.fork(
      lastEntry as EntryId,
      {
        ownership: { kind: "ownerless" },
        agent: { ...agentOf(model) },
        init: async (tx, created) => {
          if (provider) (await tx.doc(ProviderDoc, created)).sessionId = provider.sessionId;
        },
      },
      context,
    );
    const agent = await this.harness.snapshot(AgentDoc, child.id, context);
    await this.track(child.id);
    return { id: child.id, instructionsHash: hashOf(agent?.instructions ?? "") };
  }

  /** The entry where a conversation was last shortened to a summary, or 0. What came before may be out of the agent's sight. */
  async shortened(id: number): Promise<number> {
    const { head } = await this.get(id).context(context);
    return head && CompactionEntry.is(head) ? head.id : 0;
  }

  /** Starts watching a stored conversation. */
  async track(id: number): Promise<void> {
    if (this.conversations.has(id)) return;
    const conversation = await this.harness.conversation(id as ConversationId, context);
    if (!conversation) throw new Error("The engine does not have this conversation");
    this.conversations.set(id, conversation);
    const watch = await conversation.watch(context);
    const read = (value: typeof watch.value) => {
      this.states.set(id, { entries: value.entries, live: value.docs["pi.live"] as unknown as LiveState | undefined });
    };
    read(watch.value);
    watch.start(async (call) => {
      if (call.kind !== "value") return;
      read(call.value);
      this.publish(id);
    });
  }

  configure(id: number, { model, instructions }: { model?: ModelRef; instructions?: string }): Promise<void> {
    return this.get(id).configure({ ...agentOf(model), instructions }, context);
  }

  /**
   * Hands over a question, or with `again` another attempt at the last one, and waits for the end. Handing over the
   * same run twice, as after a restart, finds the first one. `placed` is called once the engine has stored it.
   */
  async run(id: number, run: { id: string; question: Content; again: boolean; firstEntry?: number }, placed?: () => void): Promise<Outcome> {
    const conversation = this.get(id);
    const submission = await conversation.submit(
      run.again ? { type: "continue", requestId: run.id } : { type: "input", content: run.question, requestId: run.id },
      context,
    );
    this.runs.set(submission.id, run.id);
    placed?.();
    this.publish(id);
    const end = await submission.wait(context);
    this.runs.delete(submission.id);

    const firstEntry = end.type === "input" ? end.entry : run.firstEntry;
    if (firstEntry === undefined) return { state: "stopped", parts: [], error: "Not sent." };
    const entries = await this.exchangeEntries(conversation, firstEntry);
    const result = { parts: toParts(entries), tokens: toTokens(entries), model: toModel(entries), firstEntry, lastEntry: entries.at(-1)?.id };
    if (end.status === "done") {
      // Ended at "End here": the last word is a tool call, not an answer.
      const last = entries.findLast((entry) => AssistantEntry.is(entry))?.model?.[0];
      const cut = last?.role === "assistant" && last.content.some((block) => block.type === "toolCall");
      return { ...result, state: cut ? "stopped" : "finished" };
    }
    if (end.reason === "aborted") return { ...result, state: "stopped" };
    const detail = typeof end.detail === "string" ? end.detail : undefined;
    const known: Record<string, string> = {
      no_model: "This model is not available. Pick another one or sign in again.",
      interrupted: "Wanderful was closed several times while the model was answering.",
      run_failed: "Not sent, because the question before it failed.",
    };
    return { ...result, state: "failed", error: known[end.reason!] ?? detail ?? String(end.reason) };
  }

  /** Answers an action's question, asked with `key`. False if it was already answered or has ended. */
  async decide(action: string, key: string, allow: boolean): Promise<boolean> {
    return (await this.harness.signal(Number(action) as TaskId, Decision, key, { allow }, context)) === "delivered";
  }

  /** Gives the agent what the user answered. False if that was done already or the question has ended. */
  async answer(action: string, key: string, answer: string): Promise<boolean> {
    return (await this.harness.signal(Number(action) as TaskId, Answer, key, { answer }, context)) === "delivered";
  }

  /** Decides again about a call that waits, with the permissions as they are now. */
  async look(task: number, key: string): Promise<void> {
    await this.harness.signal(task as TaskId, Look, key, {}, context);
  }

  /** Goes on after a command was cut off, or ends the exchange there. */
  async goOn(id: number, go: boolean): Promise<boolean> {
    const task = this.holds.get(id);
    if (task === undefined) return false;
    return (await this.harness.signal(task, GoOn, "go", { go }, context)) === "delivered";
  }

  /** Stops the running answer and its command, and takes back questions still in the queue. */
  async stop(id: number): Promise<void> {
    await this.get(id).abort(context);
  }

  /** Continues what the last process left unfinished. */
  resume(): void {
    this.harness.resume();
  }

  /** Tells `onLive` what a conversation looks like now. */
  publish(id: number): void {
    const before = this.queue.get(id) ?? Promise.resolve();
    const next = before
      .then(() => this.readLive(id))
      .then((live) => live && this.options.onLive(live))
      .catch((error) => {
        if (!this.closing) this.options.onProblem(`live view: ${error instanceof Error ? error.message : error}`);
      });
    this.queue.set(id, next);
  }

  async close(): Promise<void> {
    this.closing = true;
    this.unwatch();
    await this.harness.close(context);
  }

  private async readLive(id: number): Promise<Live | undefined> {
    const state = this.states.get(id);
    const run = state?.live?.run;
    const runId = run?.inputs.map((input) => this.runs.get(input)).find((found) => found !== undefined);
    if (!state || !run || !runId) return undefined;
    const first = run.first;
    // The view keeps only the newest entries. A long exchange needs the rest from the store.
    const entries =
      first === undefined
        ? []
        : (state.entries[0]?.id ?? Infinity) <= first
          ? state.entries.filter((entry) => entry.id >= first)
          : await this.exchangeEntries(this.get(id), first);
    const { waiting, autos } = this.options.tools;
    const asks = [...waiting.values()].some((item) => item.conversationId === id && (item.ask || item.question));
    return {
      conversationId: id,
      runId,
      state: this.holds.has(id) ? "held" : asks ? "waiting" : "running",
      parts: toParts(entries, state.live, waiting, autos),
    };
  }

  /** Everything from the question at `first` up to the next question. */
  private async exchangeEntries(conversation: Conversation, first: number): Promise<EntryRecord[]> {
    const found: EntryRecord[] = [];
    let cursor: Parameters<Conversation["entries"]>[2];
    do {
      const page = await conversation.entries({ minEntryId: first as EntryId, order: "ascending" }, 500, cursor, context);
      for (const entry of page.items) {
        if (UserEntry.is(entry) && entry.id !== first) return found;
        found.push(entry);
      }
      cursor = page.next;
    } while (cursor !== undefined);
    return found;
  }

  private get(id: number): Conversation {
    const conversation = this.conversations.get(id);
    if (!conversation) throw new Error("This conversation is not open");
    return conversation;
  }
}
