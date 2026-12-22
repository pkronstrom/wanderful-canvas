import { createContext, useContext } from "react";
import type { ModelRef, NodeLayout } from "../shared.ts";

export type Branch = { id: string; from?: string; quote?: string; question: string; questionId: string };

/** Everything the map can ask for. The map knows only this, not where it is running or who answers. */
export type Commands = {
  /** These resolve to whether it worked. A failure is shown to the user. */
  ask(conversation: string, question: string, id: string): Promise<boolean>;
  branch(branch: Branch, at?: { x: number; y: number }): Promise<boolean>;
  again(conversation: string): void;
  decide(conversation: string, action: string, key: string, allow: boolean, forConversation: boolean): void;
  goOn(conversation: string, go: boolean): void;
  stop(conversation: string): void;
  askAgain(conversation: string): void;
  useNewInstructions(conversation: string): void;
  setModel(conversation: string, model: ModelRef): void;
  rename(conversation: string, name: string): void;
  remove(conversation: string): void;
  restore(conversations: string[]): void;
  /** Can be undone, unless `silent`. `front` keeps its place and the others make room for it. */
  arrange(nodes: NodeLayout[], options?: { silent?: boolean; front?: string }): void;
  /** Makes a conversation the current one. */
  select(conversation: string): void;
  openReader(conversation: string, exchange?: string): void;
};

export const CommandsContext = createContext<Commands | undefined>(undefined);
export const useCommands = () => useContext(CommandsContext)!;
