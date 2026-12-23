import { UserError } from "../errors.ts";
import type { ModelRef, ServedModelState } from "../shared.ts";
import { modelsAt } from "./client.ts";
import { NotKnown, Servers } from "./server.ts";

/** Seconds. `pause`: so long an answer may do something else, such as run a command, before its model counts as free. `look`: between two looks at whether it is. */
export const MODEL_TIMES = { start: 600, idle: 600, end: 10, pause: 30, look: 0.25 };

/** A model that a plugin gives, with the line that starts it. `key`: the plugin and the word for the model. `id`: what the server calls it. */
export type Served = { key: string; plugin: string; id: string; name: string; context: number; thinks: boolean; /** The same server offers it beside each of the others. */ small?: boolean; address: string; line: string[] };
/** The name under which the models of a plugin are kept with a conversation. */
export const providerFor = (plugin: string) => `plugin:${plugin}`;
/** The small ones stand apart, because no conversation can pick them. */
export const smallFor = (provider: string) => `${provider}/small`;
export const isServed = (provider: string) => provider.startsWith("plugin:");

/** An answer that a conversation is waiting for. `tell`: what its model needs before it can go on, or nothing. */
export type Run = { model(): ModelRef | undefined; name(): string; tell(says?: string): void };
/** For a project: says that an answer is wanted. Gives what to call when it has ended. */
export type Answers = (run: Run) => () => void;
/** The model may be asked now. `began`: its first words are there. `ended`: it is done, however it ended. */
export type Turn = { began(): void; ended(): void };

type Start = { one: Served; waiting: number; cancel: AbortController; work: Promise<void> };
/** An address, where one model runs at a time. `now`: the one that was asked last. `going`: how many answers it is writing. `last`: when it wrote the last one. `fresh`: it was started and has said nothing yet. Many load the model only with the first question. */
type Spot = { now?: Served; going: number; /** How many answers a small model is writing beside it. */ beside: number; last: number; start?: Start; fresh?: boolean };

const stopped = () => new UserError("Stopped.");
const endOf = (signal?: AbortSignal) => new Promise<never>((_, no) => signal?.addEventListener("abort", () => no(stopped()), { once: true }));
const presetOf = ({ name, address, id }: Served) => ({ name, url: address, model: id, stop: "idle" as const });

/**
 * Starts the models of plugins when a conversation asks them something, one at a time for each address, and stops them when nobody does.
 * Only a question or the user starts one. What helps along, such as summaries, may use one that is there, and never starts or swaps it.
 * A small one is for that: it starts the server when none is there, which loads nothing else, and never swaps one either.
 */
export class ModelServers {
  readonly servers = new Servers("models-running", MODEL_TIMES);
  private spots = new Map<string, Spot>();
  private runs = new Map<Run, { failed?: string }>();
  private problems = new Map<string, string>();
  private closed = false;

  /** `offers`: what the user allows now. `list`: puts them in the list of models. */
  constructor(private offers: () => Served[], private list: (all: Served[]) => void = () => {}) {}

  answers: Answers = (run) => {
    this.runs.set(run, {});
    return () => {
      this.runs.delete(run);
      run.tell();
    };
  };
  private runsOf = ({ plugin, id }: Served) => [...this.runs].filter(([run]) => {
    const model = run.model();
    return model?.modelId === id && model.provider === providerFor(plugin);
  });
  private spotOf({ address }: Served): Spot {
    const spot = this.spots.get(address) ?? { going: 0, beside: 0, last: 0 };
    this.spots.set(address, spot);
    return spot;
  }
  private say(one: Served, says?: string): void {
    for (const [run] of this.runsOf(one)) run.tell(says);
  }

  /** What another model is doing that must not be cut off. */
  private busy({ now, going, beside, last, start }: Spot, one: Served): string | undefined {
    if (start && start.one.key !== one.key) return `${start.one.name}, which is starting`;
    if (!now || now.key === one.key) return undefined;
    if (beside) return `${now.name}, which stays until a summary is written`;
    const [run] = this.runsOf(now);
    // An answer that waits for the user, or for a long command, must not keep the others waiting. Its model comes back when it goes on.
    if (!going && !(run && Date.now() - last < MODEL_TIMES.pause * 1000)) return undefined;
    return `${now.name}, which is answering${run ? ` in “${run[0].name() || "another conversation"}”` : ""}`;
  }

  /** Waits until a model is there and may be asked. */
  async take(one: Served, signal?: AbortSignal): Promise<Turn> {
    if (one.small) return this.takeSmall(one, signal);
    const spot = this.spotOf(one);
    const runs = this.runsOf(one);
    // The engine tries some errors again by itself. A start that failed for this answer would only fail again.
    const failed = runs.every(([, { failed }]) => failed) && runs[0]?.[1].failed;
    if (failed) throw new UserError(failed);
    if (!runs.length && (spot.start || spot.now?.key !== one.key)) throw new UserError(`${one.name} is not running, and only a question starts it.`);
    try {
      for (;;) {
        if (signal?.aborted || this.closed) throw stopped();
        // It is answering already, so it is there.
        if (spot.now?.key === one.key && spot.going) break;
        const other = this.busy(spot, one);
        if (other) this.say(one, `Waiting for ${other}`);
        if (other || spot.start?.cancel.signal.aborted) await Bun.sleep(MODEL_TIMES.look * 1000);
        else {
          await this.start(spot, one, runs.length > 0, signal);
          break;
        }
      }
    } catch (error) {
      this.say(one);
      if (error instanceof UserError && !signal?.aborted) for (const [, state] of runs) state.failed = error.message;
      throw error;
    }
    return this.turn(spot, one);
  }
  /** Whichever server is there offers it. Without one, the last is started again, or the first of its plugin. */
  private async takeSmall(small: Served, signal?: AbortSignal): Promise<Turn> {
    const spot = this.spotOf(small);
    while (spot.start?.cancel.signal.aborted && !signal?.aborted) await Bun.sleep(MODEL_TIMES.look * 1000);
    if (signal?.aborted || this.closed) throw stopped();
    const mine = this.offers().filter(({ plugin, address, small: other }) => plugin === small.plugin && address === small.address && !other);
    const one = spot.start?.one ?? mine.find(({ key }) => key === spot.now?.key) ?? mine[0];
    if (!one) throw new UserError(`${small.name} may not be started. See Settings, Providers.`);
    // Counted from the start on, so that nothing takes the server away in between.
    spot.beside++;
    let over = false;
    const ended = () => {
      if (over) return;
      over = true;
      spot.beside--;
      this.rest(spot, one);
    };
    try {
      if (!(spot.now?.key === one.key && spot.going)) await this.start(spot, one, true, signal);
    } catch (error) {
      ended();
      throw error;
    }
    return { began: () => {}, ended };
  }
  private rest(spot: Spot, one: Served): void {
    if (!spot.going && !spot.beside && this.servers.running().includes(one.key)) this.servers.rest(one.key, presetOf(one));
  }
  private turn(spot: Spot, one: Served): Turn {
    spot.going++;
    this.say(one, spot.fresh ? startingOf(one) : undefined);
    let over = false;
    return {
      began: () => {
        if (spot.fresh) this.say(one);
        spot.fresh = false;
      },
      ended: () => {
        if (over) return;
        over = true;
        spot.going--;
        spot.last = Date.now();
        this.say(one);
        this.rest(spot, one);
      },
    };
  }

  /** All who need the same model wait for the same start. When none of them does any more, it is stopped. */
  private async start(spot: Spot, one: Served, may: boolean, signal?: AbortSignal): Promise<void> {
    const start = (spot.start ??= this.begin(spot, one, may));
    start.waiting++;
    // For those that come later.
    if (spot.fresh) this.say(one, startingOf(one));
    try {
      await Promise.race([start.work, endOf(signal)]);
    } finally {
      if (!--start.waiting && spot.start === start) start.cancel.abort();
    }
  }
  private begin(spot: Spot, one: Served, may: boolean): Start {
    const cancel = new AbortController();
    if (may) this.problems.delete(one.key);
    const work = this.bring(spot, one, may, cancel.signal).then(
      () => { spot.now = one; },
      (error) => {
        spot.fresh = false;
        if (may && !cancel.signal.aborted) this.problems.set(one.key, error instanceof Error ? error.message : String(error));
        throw error;
      },
    ).finally(() => { spot.start = undefined; });
    work.catch(() => {}); // those who wait for it say it
    return { one, waiting: 0, cancel, work };
  }
  private async bring(spot: Spot, { key, name }: Served, may: boolean, over: AbortSignal): Promise<void> {
    const all = this.offers();
    // Only now, because the user may have taken it back, or the program may be somewhere else.
    const one = all.find((other) => other.key === key);
    if (!one) throw new UserError(`${name} may not be started. See Settings, Providers.`);
    const { host } = new URL(one.address);
    if (may) for (const other of this.servers.running()) if (other !== key && (all.find((it) => it.key === other)?.address ?? one.address) === one.address) await this.servers.stop(other);
    try {
      await this.servers.ready(key, presetOf(one), may ? one.line : undefined, over, undefined, () => {
        spot.fresh = true;
        this.say(one, startingOf(one));
      });
    } catch (error) {
      if (!(error instanceof NotKnown)) throw error;
      if (!this.servers.running().includes(key)) throw new UserError(`Another server is at ${host}, and it does not have ${name}. Wanderful did not start it, so it does not stop it. Stop it yourself, and try again.`);
      await this.servers.stop(key);
      throw new UserError(`The server was started, but it has no model with the name ${one.id}. The plugin has to name it as the server does.`);
    }
  }

  /** For Settings: every model that is allowed, and what it is doing. */
  async state(): Promise<ServedModelState[]> {
    const [all, ours] = [this.offers(), this.servers.running()];
    const free = [...new Set(all.map(({ address }) => address))].filter((address) => !all.some((one) => one.address === address && ours.includes(one.key)));
    const others = new Map(await Promise.all(free.map(async (address) => [address, await modelsAt({ url: address }, undefined, 800)] as const)));
    return all.map((one) => {
      if (one.small) return { key: one.key, plugin: one.plugin, name: one.name, now: "off", answering: this.spotOf(one).beside > 0, small: true };
      const spot = this.spotOf(one);
      const now = spot.start?.one.key === one.key ? "starting" : ours.includes(one.key) ? "running" : others.get(one.address)?.includes(one.id) ? "other" : "off";
      return { key: one.key, plugin: one.plugin, name: one.name, now, answering: spot.now?.key === one.key && spot.going > 0, problem: this.problems.get(one.key) };
    });
  }
  private offer(key: string): Served {
    const one = this.offers().find((one) => one.key === key && !one.small);
    if (!one) throw new UserError("This model is not there any more.");
    return one;
  }
  /** The user wants it now. It goes on starting after this, and `state` tells how that went. */
  startNow(key: string): void {
    const one = this.offer(key);
    const spot = this.spotOf(one);
    const other = this.busy(spot, one);
    if (other) throw new UserError(`Not now. It would stop ${other}.`);
    if (spot.start?.cancel.signal.aborted) throw new UserError(`${one.name} is just stopping. Try again in a moment.`);
    void this.start(spot, one, true).then(() => this.rest(spot, one), () => {});
  }
  async stopNow(key: string): Promise<void> {
    const one = this.offer(key);
    const spot = this.spotOf(one);
    if (spot.start?.one.key === key) {
      spot.start.cancel.abort();
      return spot.start.work.catch(() => {});
    }
    if (spot.now?.key === key && spot.going) throw new UserError(`${one.name} is answering${this.runsOf(one)[0] ? ` in “${this.runsOf(one)[0]![0].name()}”` : ""}. Stop that first.`);
    await this.servers.stop(key);
  }

  /** The user switched plugins or took a program back. What may not run any more is stopped, also in the middle of an answer. */
  changed(): void {
    const offers = this.offers();
    this.list(offers);
    const all = new Set(offers.map(({ key }) => key));
    for (const { start } of this.spots.values()) if (start && !all.has(start.one.key)) start.cancel.abort();
    for (const key of this.servers.running()) if (!all.has(key)) void this.servers.stop(key).catch((error) => console.error("model", error));
  }
  /** Those from before a crash. An answer that goes on finds its own, and the others end by themselves. */
  tidy(): void {
    this.changed();
    for (const key of this.servers.running()) this.servers.rest(key, { stop: "idle" });
  }
  async close(): Promise<void> {
    this.closed = true;
    const starts = [...this.spots.values()].flatMap(({ start }) => start ?? []);
    for (const { cancel } of starts) cancel.abort();
    await Promise.all(starts.map(({ work }) => work.catch(() => {})));
    await Promise.all(this.servers.running().map((key) => this.servers.stop(key)));
    await this.servers.settled();
  }
}
const startingOf = ({ name }: Served) => `Starting ${name}. This can take a minute or more`;
