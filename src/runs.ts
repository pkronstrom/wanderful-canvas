import { join } from "node:path";
import { Engine, ENGINE_VERSION, type Live, projectInstructions } from "./engine/index.ts";
import type { Models } from "./engine/models.ts";
import type { Waiting } from "./engine/tools.ts";
import type { ConversationInfo, Exchange, LiveEvent, ModelRef, ProjectInfo, RunningCommand, Snapshot } from "./shared.ts";
import { type ConversationRow, type ExchangeRow, ProjectDb } from "./store/project-db.ts";
import { Leftovers } from "./tools/leftovers.ts";
import { realPath } from "./tools/rules.ts";

/** Something the user can correct. The page shows the message. */
export class UserError extends Error {}

type Listener = (event: LiveEvent) => void;

const toExchange = (row: ExchangeRow): Exchange => ({
  id: row.id,
  number: row.number,
  question: row.question,
  state: row.state,
  parts: row.parts,
  error: row.error,
  tokens: row.tokens,
  createdAt: row.createdAt,
});

/** One open project: its conversations, what is running in them, and who is watching. */
export class Project {
  private conversations = new Map<string, ConversationRow>();
  private exchanges = new Map<string, ExchangeRow[]>();
  private listeners = new Map<string, Set<Listener>>();
  private runExchange = new Map<string, string>();
  /** Questions are taken one at a time per conversation, so their order is the order they were sent in. */
  private line: Promise<unknown> = Promise.resolve();
  private stale = new Set<string>();
  private commandsSeen = "";
  private timer?: Timer;
  private closing = false;

  private constructor(
    readonly info: ProjectInfo,
    private db: ProjectDb,
    private engine: Engine,
    private leftovers: Leftovers,
    private waiting: Map<number, Waiting>,
    private person: string,
  ) {}

  static async open(info: ProjectInfo, dir: string, models: Models, onProblem: (message: string) => void): Promise<Project> {
    const db = await ProjectDb.open(dir, ENGINE_VERSION);
    const leftovers = new Leftovers(join(dir, "commands"));
    const waiting = new Map<number, Waiting>();
    let project: Project | undefined;
    const byEngine = (id: number) => [...(project?.conversations.values() ?? [])].find((row) => row.engineId === id);
    const stale = new Set(leftovers.running().map((item) => item.id));
    let engine: Engine;
    try {
      engine = await Engine.open({
        db: db.db,
        models,
        tools: {
          root: realPath(info.path),
          leftovers,
          waiting,
          lockedBy: () => (stale.size ? leftovers.running().find((item) => stale.has(item.id))?.command : undefined),
          changesAllowed: (id) => byEngine(id)?.allowChanges ?? false,
          interrupted: async (id) => {
            const row = byEngine(id);
            if (row) await project!.setAllowChanges(row, false);
          },
        },
        onLive: (live) => project?.showLive(live),
        onProblem,
      });
    } catch (error) {
      await db.db.close();
      throw error;
    }
    project = new Project(info, db, engine, leftovers, waiting, await db.person());
    project.stale = stale;
    await project.recover();
    project.timer = setInterval(() => project!.watchCommands(), 2000);
    return project;
  }

  /** Reads what is stored and picks up every run that had not ended. */
  private async recover(): Promise<void> {
    for (const row of await this.db.conversations()) {
      this.conversations.set(row.id, row);
      this.exchanges.set(row.id, await this.db.exchanges(row.id));
      await this.engine.track(row.engineId);
    }
    for (const run of await this.db.openRuns()) {
      const exchange = this.find(run.exchangeId);
      if (exchange) await this.start(run.id, exchange, run.again);
    }
    this.engine.resume();
  }

  /** The project's conversation, made on first use. Step 3 adds more of them. */
  async conversation(defaultModel: ModelRef | undefined): Promise<string> {
    return this.inLine(async () => {
      const known = this.conversations.values().next().value;
      if (known) return known.id;
      const { text, hash } = projectInstructions(realPath(this.info.path));
      const row: ConversationRow = {
        id: crypto.randomUUID(),
        name: "Conversation",
        engineId: await this.engine.create(defaultModel, text),
        headId: null,
        model: defaultModel,
        instructionsHash: hash,
        allowChanges: false,
      };
      await this.db.addConversation(row, this.info.path, this.person);
      this.conversations.set(row.id, row);
      this.exchanges.set(row.id, []);
      return row.id;
    });
  }

  /** Takes a question. The page makes the id, so sending the same question twice is harmless. */
  async ask(conversationId: string, id: string, question: string): Promise<void> {
    await this.inLine(async () => {
      const row = this.get(conversationId);
      if (this.find(id)) return;
      if (!question.trim()) throw new UserError("Write a question first.");
      if (!row.model) throw new UserError("Sign in and pick a model first.");
      const list = this.exchanges.get(conversationId)!;
      const last = list.at(-1);
      if (last && !last.closed && last.state === "failed") {
        await this.db.closeExchange(last.id);
        last.closed = true;
      }
      const exchange: ExchangeRow = {
        id,
        conversationId,
        number: (last?.number ?? 0) + 1,
        question,
        state: list.some((item) => !item.closed) ? "queued" : "running",
        parts: [],
        createdAt: Date.now(),
        closed: false,
      };
      const runId = crypto.randomUUID();
      await this.db.addExchange(exchange, runId, this.person);
      list.push(exchange);
      this.tell(conversationId, { type: "exchange", exchange: toExchange(exchange) });
      await this.start(runId, exchange, false);
    });
  }

  /** Tries the last question again after it failed. */
  async again(conversationId: string): Promise<void> {
    await this.inLine(async () => {
      this.get(conversationId);
      const last = this.exchanges.get(conversationId)!.at(-1);
      if (!last || last.closed || last.state !== "failed") throw new UserError("There is nothing to try again.");
      const runId = crypto.randomUUID();
      await this.db.addRun(runId, last.id);
      last.state = "running";
      last.error = undefined;
      this.tell(conversationId, { type: "exchange", exchange: toExchange(last) });
      // If the question itself never reached the engine, send it. Otherwise ask for an answer to it.
      await this.start(runId, last, last.firstEntry !== undefined);
    });
  }

  /** Hands a run to the engine, returns once the engine has stored it, and stores the result when it ends. */
  private start(runId: string, exchange: ExchangeRow, again: boolean): Promise<void> {
    this.runExchange.set(runId, exchange.id);
    const conversation = this.get(exchange.conversationId);
    return new Promise((placed, refused) => {
      this.engine
        .run(conversation.engineId, { id: runId, question: exchange.question, again, firstEntry: exchange.firstEntry }, placed)
        .then(async ({ lastEntry, ...outcome }) => {
          this.runExchange.delete(runId);
          Object.assign(exchange, outcome, { error: outcome.error, closed: outcome.state !== "failed" });
          await this.db.endRun(runId, exchange, lastEntry);
          this.tell(exchange.conversationId, { type: "exchange", exchange: toExchange(exchange) });
        })
        .catch((error) => {
          if (this.closing) return placed();
          console.error("run", error);
          refused(error);
        });
    });
  }

  /** Answers a question about one action. */
  async decide(conversationId: string, action: string, key: string, allow: boolean, forConversation: boolean): Promise<void> {
    const row = this.get(conversationId);
    const item = this.waiting.get(Number(action));
    if (!item?.ask || item.ask.key !== key || item.conversationId !== row.engineId)
      throw new UserError("This question has changed or was already answered.");
    const all = allow && forConversation;
    if (all && !item.ask.canAllowAll) throw new UserError("This can only be allowed once.");
    const exchange = this.exchanges.get(conversationId)!.find((one) => !one.closed && one.state !== "failed");
    if (!exchange) throw new UserError("This question is no longer open.");
    await this.db.addApproval({ action, key, exchangeId: exchange.id, what: item.what, allowed: allow, all, person: this.person });
    if (all) await this.setAllowChanges(row, true);
    if (!(await this.engine.decide(action, key, allow))) throw new UserError("This was already answered.");
  }

  async goOn(conversationId: string, go: boolean): Promise<void> {
    if (!(await this.engine.goOn(this.get(conversationId).engineId, go))) throw new UserError("This was already answered.");
  }

  stop(conversationId: string): Promise<void> {
    return this.engine.stop(this.get(conversationId).engineId);
  }

  async setModel(conversationId: string, model: ModelRef): Promise<void> {
    const row = this.get(conversationId);
    await this.engine.configure(row.engineId, { model });
    await this.db.setModel(row.id, model);
    row.model = model;
    this.tellInfo(row);
  }

  async setAllowChanges(row: ConversationRow | string, allow: boolean): Promise<void> {
    const conversation = typeof row === "string" ? this.get(row) : row;
    await this.db.setAllowChanges(conversation.id, allow);
    conversation.allowChanges = allow;
    this.tellInfo(conversation);
  }

  /** Starts using the instruction file as it is now. */
  async useNewInstructions(conversationId: string): Promise<void> {
    const row = this.get(conversationId);
    const { text, hash } = projectInstructions(realPath(this.info.path));
    await this.engine.configure(row.engineId, { instructions: text });
    await this.db.setInstructions(row.id, hash);
    row.instructionsHash = hash;
    this.tellInfo(row);
  }

  /** Ends a command that is still running, or forgets it and lets changes go on beside it. */
  command(id: string, what: "end" | "release"): void {
    if (what === "end") this.leftovers.end(id);
    else this.leftovers.release(id);
    this.watchCommands();
  }

  /** Commands with a program still running that no answer is waiting for. */
  private commands(): RunningCommand[] {
    const working = new Set<string>();
    for (const [, list] of this.exchanges)
      for (const exchange of list)
        if (!exchange.closed)
          for (const part of exchange.parts) if (part.type === "tool" && part.action) working.add(part.action);
    return this.leftovers
      .running()
      .filter((item) => this.stale.has(item.id) || !working.has(item.id))
      .map((item) => ({ id: item.id, command: item.command, locks: this.stale.has(item.id) }));
  }

  private watchCommands(): void {
    const seen = JSON.stringify(this.commands());
    if (seen === this.commandsSeen) return;
    this.commandsSeen = seen;
    for (const row of this.conversations.values()) this.tellInfo(row);
  }

  /** Sends the whole conversation, then every change, until the returned function is called. */
  watch(conversationId: string, listener: Listener): () => void {
    const row = this.get(conversationId);
    listener({ type: "snapshot", ...this.snapshot(row) });
    const all = this.listeners.get(conversationId) ?? new Set();
    this.listeners.set(conversationId, all.add(listener));
    return () => all.delete(listener);
  }

  status(): "working" | "asking" | undefined {
    const open = [...this.exchanges.values()].flat().filter((item) => !item.closed && item.state !== "failed");
    if (open.some((item) => item.state === "waiting" || item.state === "held")) return "asking";
    return open.length ? "working" : undefined;
  }

  async close(): Promise<void> {
    this.closing = true;
    clearInterval(this.timer);
    await this.engine.close(); // also closes the database file they share
  }

  private snapshot(row: ConversationRow): Snapshot {
    return { project: this.info, conversation: this.describe(row), exchanges: this.exchanges.get(row.id)!.map(toExchange) };
  }

  private describe(row: ConversationRow): ConversationInfo {
    return {
      id: row.id,
      name: row.name,
      model: row.model,
      allowChanges: row.allowChanges,
      instructionsChanged: projectInstructions(realPath(this.info.path)).hash !== row.instructionsHash,
      commands: this.commands(),
    };
  }

  private showLive({ runId, state, parts }: Live): void {
    const exchange = this.find(this.runExchange.get(runId) ?? "");
    if (!exchange || exchange.closed) return;
    exchange.state = state;
    exchange.parts = parts;
    this.tell(exchange.conversationId, { type: "exchange", exchange: toExchange(exchange) });
  }

  private tellInfo(row: ConversationRow): void {
    this.tell(row.id, { type: "conversation", conversation: this.describe(row) });
  }

  private tell(conversationId: string, event: LiveEvent): void {
    for (const listener of this.listeners.get(conversationId) ?? []) listener(event);
  }

  private find(exchangeId: string): ExchangeRow | undefined {
    for (const list of this.exchanges.values()) for (const item of list) if (item.id === exchangeId) return item;
    return undefined;
  }

  private get(conversationId: string): ConversationRow {
    const row = this.conversations.get(conversationId);
    if (!row) throw new UserError("This conversation is not here.");
    return row;
  }

  private inLine<T>(work: () => Promise<T>): Promise<T> {
    const result = this.line.then(work);
    this.line = result.catch(() => {});
    return result;
  }
}
