import type { SignalKey } from "@earendil-works/pi-durable";
import type { Ask } from "../shared.ts";

// What the gate does with a canvas_open that wants a text first: ask the user, start it, and wait until it is there.

type Box = { id: string; title: string };
/** One question to the user. `of`: exactly what a yes is for. */
export type TextAsk = { reason: string; subject: string; about?: string; of: string };
/** Something on its way. `mine`: this call started it, and not the user or another conversation. */
export type Started = { box: string; sound: boolean; mine: boolean };
/** What the call then opens, and what the agent hears beside it. `ended`: why there is no text. */
export type Fetched = { box: string; note?: string; ended?: string };
export type TextWanted =
  | { refuse: string }
  /** Nothing has to be fetched. */
  | { open: string; note?: string }
  | { box: Box; going: Started }
  /** `address`: of a link. When the user adds or reads it meanwhile, the question is not needed any more. */
  | { box?: Box; title: string; asks: TextAsk[]; address?: string; start(): Promise<Started> };
export type TextNow = { note: string } | { done: Fetched } | { ended: string };

export type TextHost = {
  wanted(conversationId: number, call: string, id: string, more: boolean): Promise<TextWanted>;
  now(started: Started): TextNow;
};

/** Kept with the call, so that a restart neither asks, fetches nor pays again. */
export const STARTED = "wanderful.text-started", FETCHED = "wanderful.text", ABOUT = "wanderful.text-box";

/** An address is always read first: there is nothing else to open. */
export const wantsText = (name: string, args: Record<string, unknown>) => name === "canvas_open" && (args.fetch === true || /^\s*https?:/i.test(String(args.id)));

/** What the gate of `tools.ts` lends to this. */
type Sleep = { sleep: { until: number } | { signals: readonly SignalKey<{}>[] } };
type Gate = {
  recall<T>(name: string): Promise<T | undefined>;
  keep(name: string, value: Started | Fetched | Box): Promise<unknown>;
  key(of: string): string;
  /** The user's answer, if there is one. */
  answer(key: string): Promise<boolean | undefined>;
  ask(ask: Pick<Ask, "key" | "reason" | "about">, subject: string, text: { box?: string; address?: string }): Promise<Sleep>;
  /** Looks again in a moment. */
  wait(note: string, subject: string, going: Started): Sleep;
  refused: string;
};

/** Nothing when the call may go on, words when it may not, and otherwise until when it sleeps. */
export async function fetchText(host: TextHost, me: number, call: string, { id, more }: { id: string; more: boolean }, gate: Gate): Promise<Sleep | { block: string } | undefined> {
  let started = await gate.recall<Started>(STARTED);
  if (!started) {
    const wanted = await host.wanted(me, call, id, more);
    if ("refuse" in wanted) return { block: wanted.refuse };
    if ("open" in wanted) {
      await gate.keep(FETCHED, { box: wanted.open, ...(wanted.note && { note: wanted.note }) });
      return undefined;
    }
    if (wanted.box) await gate.keep(ABOUT, wanted.box);
    if ("going" in wanted) started = wanted.going;
    else {
      for (const { of, subject, reason, about } of wanted.asks) {
        const key = gate.key(of);
        const yes = await gate.answer(key);
        if (yes === undefined) return gate.ask({ key, reason, about }, subject, { box: wanted.box?.id, address: wanted.address });
        if (!yes) return { block: `${gate.refused} Nothing was read, so do not say what is there.` };
      }
      try {
        started = await wanted.start();
      } catch (error) {
        return { block: error instanceof Error ? error.message : String(error) };
      }
    }
    await gate.keep(STARTED, started);
  }
  const now = host.now(started);
  if ("note" in now) return gate.wait(now.note, (await gate.recall<Box>(ABOUT))?.title ?? id, started);
  // The call itself says what went wrong. Only what the user or a rule did not allow is blocked.
  await gate.keep(FETCHED, "ended" in now ? { box: started.box, ended: now.ended } : now.done);
  return undefined;
}
