import { type Hearing, isSound, type Item, type ServiceInfo } from "./shared.ts";

// Words about sound that the page and the questions of agents share, so that both say the same.

/** What an hour costs, in as few digits as say it. */
export const money = (price: number) => (price ? `$${price.toFixed(2)}` : "nothing");
/** Where the sound goes, and what it costs. "Stays on this Mac" is only said of this Mac. */
export function goesTo({ where, host, price }: Pick<ServiceInfo, "where" | "host" | "price">): string {
  if (where === "mac") return "Stays on this Mac";
  const cost = price === undefined ? "Its price is not known here" : `About ${money(price)} for an hour of sound`;
  return where === "home" ? `The sound goes to ${host} in your own network, where others could listen in` : `The sound goes to ${host}. ${cost}`;
}

export const lengthOf = (seconds: number) => (seconds < 60 ? "Less than a minute" : `${Math.round(seconds / 60)} min`);

const percent = (done: number) => `${Math.round(done * 100)}%`;
const part = (done?: number) => (done === undefined ? "" : `, ${percent(done)}`);
/** How far the sound of a box is on its way to text. */
export function hearingSays({ state, by, from, done, problem }: Hearing): string {
  if (state === "waiting") return "Waiting until other sound is done";
  if (state === "getting") return `Getting the sound${from ? ` from ${from}` : ""}${part(done)}`;
  if (state === "preparing") return `Cutting the sound into parts${part(done)}`;
  if (state === "listening") return `${by} is writing down what is said${part(done)}`;
  const kept = done ? ` ${percent(done)} is written down, and is kept for a day.` : "";
  return `${state === "stopped" ? "Stopped." : (problem ?? "It did not work.")}${kept}`;
}
/** The sound of a box can become text and has not. */
export const isUnheard = (item: Item) => (item.sound ? !item.sound.said : isSound(item) && !item.small);
export const isGoing = (hearing: Hearing | undefined): hearing is Hearing & { state: "waiting" | "getting" | "preparing" | "listening" } => !!hearing && hearing.state !== "stopped" && hearing.state !== "failed";
