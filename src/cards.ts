import type { Card, LinkCard } from "./plugin-api.ts";

/** What a card may hold. It is small on purpose: the text has the rest. */
export const CARD = { title: 200, subtitle: 200, summary: 400, facts: 6, label: 30, value: 80, links: 4, name: 60, address: 2000 };
/** A card that was checked. Its picture is not fetched yet. */
export type CheckedCard = Omit<LinkCard, "picture"> & { picture?: NonNullable<Card["picture"]> };

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
/** Signs that turn the text around or cannot be seen could make it say something else than it holds. */
const UNSEEN = /[\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;
/** One line. Too long is cut and says so. */
const line = (value: unknown, most: number): string => {
  if (typeof value !== "string") return "";
  // Nothing after this would be shown, and it may be very long.
  const all = value.slice(0, most * 10).replace(UNSEEN, "").replace(/[\s\p{Cc}]+/gu, " ").trim();
  const signs = [...all];
  return signs.length > most ? `${signs.slice(0, most - 1).join("").trimEnd()}…` : all;
};
/** Only the first of a long list are looked at, so that a huge one costs nothing. */
const some = <T>(value: unknown, most: number, read: (one: Raw) => T | undefined): T[] => (Array.isArray(value) ? value.slice(0, most * 5).flatMap((one) => (isObject(one) ? (read(one) ?? []) : [])).slice(0, most) : []);

/** An address that can be shown as a link. A name to sign in with could pass for the site. */
export function cardAddress(value: unknown): string | undefined {
  const url = typeof value === "string" && value.length <= CARD.address ? URL.parse(value) : null;
  return url && url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
}

/** Takes what a plugin gave for a card, and leaves out each part that does not work. Without a title there is none. */
export function readCard(raw: unknown): CheckedCard | undefined {
  if (!isObject(raw)) return undefined;
  const title = line(raw.title, CARD.title);
  if (!title) return undefined;
  const [subtitle, summary] = [line(raw.subtitle, CARD.subtitle), line(raw.summary, CARD.summary)];
  const facts = some(raw.facts, CARD.facts, (one) => {
    const [label, value] = [line(one.label, CARD.label), line(one.value, CARD.value)];
    return label && value ? { label, value } : undefined;
  });
  const links = some(raw.links, CARD.links, (one) => {
    const [label, address] = [line(one.label, CARD.name), cardAddress(one.address)];
    return label && address ? { label, address } : undefined;
  });
  const { picture } = raw;
  const values = isObject(picture) && isObject(picture.values) ? Object.fromEntries(Object.entries(picture.values).filter((one): one is [string, string] => typeof one[1] === "string")) : {};
  return { title, ...(subtitle && { subtitle }), facts, ...(summary && { summary }), links, ...(isObject(picture) && typeof picture.want === "string" && { picture: { want: picture.want, values } }) };
}
