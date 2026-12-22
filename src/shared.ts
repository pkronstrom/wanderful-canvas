/** What the page and the backend say to each other. Neither Pi nor the database shows through here. */

/** A question the agent's tool call puts to the user. `key` ties a yes to exactly this action. */
export type Ask = {
  action: string;
  key: string;
  reason: string;
  /** Whether "allow for this conversation" is offered. Never for commands. */
  canAllowAll: boolean;
};

export type ToolState = "waiting" | "running" | "done" | "failed" | "refused" | "interrupted" | "stopped";

export type Part =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | {
      type: "tool";
      id: string;
      name: string;
      /** What it acts on: a path, a pattern or a command. */
      subject: string;
      /** What it wants to write, for a file change. */
      change?: { before?: string; after: string }[];
      state: ToolState;
      /** The engine's id for this call while it is running. */
      action?: string;
      output: string;
      ask?: Ask;
      /** Why it is waiting when there is nothing to answer. */
      note?: string;
    };

export type Tokens = { fresh: number; reused: number; output: number };

/** `held`: a command was cut off, and the user chooses whether to go on. */
export type ExchangeState = "queued" | "running" | "waiting" | "held" | "finished" | "failed" | "stopped";

export type Exchange = {
  id: string;
  number: number;
  question: string;
  state: ExchangeState;
  parts: Part[];
  error?: string;
  tokens?: Tokens;
  createdAt: number;
};

export type ModelRef = { provider: string; modelId: string };

/** A command with a program still running. `locks`: it is from before a restart, so changes wait for it. */
export type RunningCommand = { id: string; command: string; locks: boolean };

export type ConversationInfo = {
  id: string;
  name: string;
  model?: ModelRef;
  allowChanges: boolean;
  /** AGENTS.md or CLAUDE.md is different from what this conversation was started with. */
  instructionsChanged: boolean;
  commands: RunningCommand[];
};

export type ProjectInfo = { id: string; name: string; path: string; openedAt: number };
export type ProjectListItem = ProjectInfo & { missing: boolean; status?: "working" | "asking" };

export type Snapshot = { project: ProjectInfo; conversation: ConversationInfo; exchanges: Exchange[] };

export type LiveEvent =
  | ({ type: "snapshot" } & Snapshot)
  | { type: "exchange"; exchange: Exchange }
  | { type: "conversation"; conversation: ConversationInfo }
  | { type: "ping" };

export type ModelInfo = ModelRef & { name: string };
export type SignIn = {
  openai?: "plan" | "key";
  anthropic?: "key";
  local?: { address: string; error?: string };
  /** A ChatGPT sign-in waiting for the browser, or why the last one failed. */
  pending?: { url: string };
  failed?: string;
};
export type ModelsState = { signIn: SignIn; models: ModelInfo[] };
