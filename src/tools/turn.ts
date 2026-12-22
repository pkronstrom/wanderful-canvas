import type { Leftover } from "./leftovers.ts";

type Holder = { id: number; ended: boolean; commands: Set<string> };

/**
 * One conversation at a time changes the project's files. It takes the turn with its first change and keeps it until
 * its answer has ended and no program that it started is still running.
 */
export class Turn {
  private holder?: Holder;
  constructor(
    private running: () => Leftover[],
    /** Remembers who has the turn, for after a restart. */
    private save: (id: number | undefined) => Promise<unknown>,
  ) {}

  /** After a restart, before anything goes on. */
  restore(id: number): void {
    this.holder = { id, ended: false, commands: new Set() };
  }

  /** Takes the turn, or says who has it and which of its commands still runs. `command` is the action about to run one. */
  async take(id: number, command?: string): Promise<{ id: number; command?: string } | undefined> {
    const { holder } = this;
    if (holder && holder.id !== id) {
      if (!holder.ended) return { id: holder.id };
      const left = this.left(holder);
      if (left) return { id: holder.id, command: left.command };
    }
    // Taken before the first wait, so two conversations cannot both see it free.
    const mine = holder?.id === id ? holder : (this.holder = { id, ended: false, commands: new Set<string>() });
    mine.ended = false;
    if (command !== undefined) mine.commands.add(command);
    if (mine !== holder) await this.save(id);
    return undefined;
  }

  /** The conversation's answer has ended. */
  async end(id: number): Promise<void> {
    const { holder } = this;
    if (holder?.id !== id) return;
    holder.ended = true;
    if (this.left(holder)) return;
    this.holder = undefined;
    await this.save(undefined);
  }

  /** Whether a conversation is changing files now, or a program that it started may be. */
  get taken(): boolean {
    return !!this.holder && (!this.holder.ended || !!this.left(this.holder));
  }

  /** Whether other conversations wait for this command. */
  holds(command: string): boolean {
    return this.holder?.commands.has(command) ?? false;
  }

  private left(holder: Holder): Leftover | undefined {
    return holder.commands.size ? this.running().find((item) => holder.commands.has(item.id)) : undefined;
  }
}
