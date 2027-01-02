import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import { UserError } from "../errors.ts";
import { environment } from "../programs.ts";
import type { Leftovers } from "../tools/leftovers.ts";
import { type Data, isData, refusedBy, type Wire } from "./talk.ts";

/** In bytes. `line`: one message. `between`: all that it says between two answers. `said`: what is kept of its errors. */
export const PROGRAM_LIMITS = { line: 8_000_000, between: 20_000_000, said: 4000 };
/** Seconds. `silent`: until an older server is tried. `end`: to end by itself. */
export const PROGRAM_TIMES = { silent: 5, end: 2 };

const isThere = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** A server that is a program on this computer. Each message is a line of JSON. */
export class Program implements Wire {
  version?: string;
  newer = true;
  patience = PROGRAM_TIMES.silent;
  private child: ChildProcess;
  private waiting = new Map<number, { done(result: Data): void; fail(error: unknown): void }>();
  private next = 1;
  private parts: Buffer[] = [];
  private size = 0;
  private heard = 0;
  private errors = "";
  private problem?: UserError;
  private gone: Promise<void>;
  private name: string;

  /** How `ours` knows this run of it. Another one can start while this one is still ending. */
  private id = randomUUID();

  /** `ours`: where it is written down, so that it is ended after a crash of ours too. `changed`: its list of tools is another one. */
  constructor([program, ...words]: string[], keys: Record<string, string>, dir: string, private ours: Leftovers, private changed: () => void, left: () => void) {
    this.name = basename(program!);
    // Not our own environment, because there can be keys in it. A group of its own, so that what it starts is ended with it.
    this.child = spawn(program!, words, { cwd: dir, env: { ...environment(), ...keys }, shell: false, detached: true, stdio: "pipe" });
    this.gone = new Promise((done) => {
      let ended = false;
      const end = (why: string) => {
        if (ended) return;
        ended = true;
        this.stop(new UserError(`${why}${this.lastWords()}`));
        process.off("exit", this.kill);
        done();
        left();
      };
      this.child.on("error", () => end(`${this.name} could not be started.`));
      // What it said last may still be on its way. What it started can hold on to its output, so that is not waited for.
      this.child.on("exit", () => setTimeout(() => end(`${this.name} ended.`), 100));
    });
    process.on("exit", this.kill);
    this.child.stdin!.on("error", () => {});
    this.child.stdout!.on("data", (part: Buffer) => this.hear(part));
    this.child.stderr!.on("data", (part: Buffer) => { this.errors = (this.errors + part.subarray(-PROGRAM_LIMITS.said).toString("utf8")).slice(-PROGRAM_LIMITS.said); });
    if (this.child.pid) ours.note(this.id, [program, ...words].join(" "), this.child.pid);
  }

  private lastWords(): string {
    const line = this.errors.replace(/\u001b\[[\d;]*m/g, "").trim().split("\n").at(-1)!.trim();
    return line && ` It said: ${line.slice(0, 200)}`;
  }

  private hear(part: Buffer): void {
    if (this.problem) return;
    this.heard += part.length;
    for (let from = 0; from < part.length; ) {
      const end = part.indexOf(10, from);
      const piece = part.subarray(from, end < 0 ? part.length : end);
      this.parts.push(piece);
      this.size += piece.length;
      if (this.size > PROGRAM_LIMITS.line || this.heard > PROGRAM_LIMITS.between) return this.stop(new UserError(`${this.name} wrote too much, so it was ended.`));
      if (end < 0) return;
      const line = Buffer.concat(this.parts).toString("utf8");
      this.parts = [];
      this.size = 0;
      from = end + 1;
      this.take(line);
    }
  }

  private take(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return; // Some print other words there too.
    }
    if (!isData(message)) return;
    const { id, method, result, error } = message;
    if (typeof method === "string") {
      if (method === "notifications/tools/list_changed") this.changed();
      // We do nothing for a server. An older one may ask all the same, and would wait.
      else if (id !== undefined) this.write({ jsonrpc: "2.0", id, ...(method === "ping" ? { result: {} } : { error: { code: -32601, message: "Method not found" } }) });
      return;
    }
    const one = this.waiting.get(id as number);
    if (!one) return;
    this.heard = 0;
    if (isData(result)) one.done(result);
    else one.fail(refusedBy(error));
  }

  private write(message: Data): void {
    if (!this.problem) this.child.stdin!.write(`${JSON.stringify(message)}\n`);
  }

  ask(method: string, params: Data, over: AbortSignal): Promise<Data> {
    return new Promise<Data>((done, fail) => {
      if (this.problem) return fail(this.problem);
      if (over.aborted) return fail(over.reason);
      const id = this.next++;
      const stop = () => {
        this.write({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id } });
        end(fail)(over.reason);
      };
      const end = <T>(then: (value: T) => void) => (value: T) => {
        over.removeEventListener("abort", stop);
        this.waiting.delete(id);
        then(value);
      };
      over.addEventListener("abort", stop);
      this.waiting.set(id, { done: end(done), fail: end(fail) });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  async tell(method: string, params?: Data): Promise<void> {
    this.write({ jsonrpc: "2.0", method, ...(params && { params }) });
  }

  /** Nothing is heard from it any more, and whoever waits is told. */
  private stop(why: UserError): void {
    if (this.problem) return;
    this.problem = why;
    this.parts = [];
    for (const { fail } of [...this.waiting.values()]) fail(why);
    void this.end();
  }

  /** At once, for when we end ourselves. */
  private kill = () => {
    try {
      if (this.child.pid) process.kill(-this.child.pid, "SIGKILL");
    } catch {}
  };

  private ending?: Promise<void>;
  /** Lets it end by itself first. What is still there after that is ended, with all that it started. */
  private end = (): Promise<void> => (this.ending ??= (async () => {
    const { pid } = this.child;
    if (!pid) return;
    const mine = this.ours.processes(this.id);
    this.child.stdin!.end();
    for (const signal of ["SIGTERM", undefined] as const) {
      for (let at = 0; at < PROGRAM_TIMES.end * 20 && mine.some((one) => isThere(one.pid)); at++) await Bun.sleep(50);
      try {
        if (signal) process.kill(-pid, signal);
      } catch {}
    }
    // Looked up again, because a number can belong to somebody else by now.
    for (const one of this.ours.processes(this.id)) {
      try {
        process.kill(one.pid, "SIGKILL");
      } catch {}
    }
    this.ours.release(this.id);
  })());

  async close(): Promise<void> {
    this.stop(new UserError(`${this.name} was stopped.`));
    await this.end();
    await Promise.race([this.gone, Bun.sleep(1000)]);
  }

  /** Writes down what it has started by now. */
  settle = (): void => void this.ours.processes(this.id);
}

/** Ends what was still running when Wanderful was ended in the middle. */
export function tidy(ours: Leftovers): void {
  for (const { id } of ours.running()) {
    for (const { pid } of ours.processes(id)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
    ours.release(id);
  }
}
