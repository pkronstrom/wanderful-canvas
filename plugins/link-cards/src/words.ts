// Everything that comes from the web is only words here: read with care, and written so that it cannot pass for something that this plugin says.
import type { Card, LinkText } from "../../../src/plugin-api.ts";

export type Raw = Record<string, unknown>;
export const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
export const object = (value: unknown): Raw => (isObject(value) ? value : {});
export const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isObject) : []);
export const words = (value: unknown) => (typeof value === "string" ? value : "");
export const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);
export const names = (value: unknown) => (Array.isArray(value) ? value.map(line).filter(Boolean) : []);

/** Only one kind of line end, and no signs that cannot be seen or that turn the text around. */
export const visible = (text: string) => text.replace(/\r\n?|[\u2028\u2029\u0085\v\f]/g, "\n").replace(/[\u0000-\u0008\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "");
export const line = (value: unknown) => visible(words(value)).replace(/\s+/g, " ").trim();
/** Words from outside, so that they are not taken for Markdown. */
export const plain = (text: string) => text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");
/** With a sign before each line, nothing in it can pass for a heading of ours. */
export const quoted = (text: string) => visible(text).replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim().split("\n").map((one) => (one ? `> ${plain(one)}` : ">")).join("\n");
// Not toLocaleString: it can need files of the system that a sealed script cannot read.
export const grouped = (value: number) => String(Math.round(value)).replace(/\B(?=(\d{3})+$)/g, ",");
export const some = (all: string[], most: number) => (all.length > most ? `${all.slice(0, most).join(", ")} and ${all.length - most} more` : all.join(", "));

export type Fact = { label: string; value: string };
export type Found = {
  /** What it is, such as "Book". */
  kind: string;
  title: string; subtitle: string; facts: Fact[]; summary: string;
  /** Only in the text: more facts, and where they come from. */
  more: string[];
  address: string;
  /** Ready Markdown. */
  body: string;
  picture?: Card["picture"]; links?: Card["links"];
};
/** The text for agents and the card for the user are made of the same, so that neither knows more than the other. */
export function textOf({ kind, title, subtitle, facts: all, summary, more, address, body, picture, links }: Found): LinkText {
  const facts = all.filter(({ value }) => value);
  const lines = [`${kind}${subtitle ? `: ${plain(subtitle)}` : ""}`, ...facts.map(({ label, value }) => `${label}: ${plain(value)}`), ...more, ...(links ?? []).map((one) => `${one.label}: ${one.address}`), address];
  return {
    title, text: `${[`# ${plain(title)}`, lines.filter(Boolean).map((one) => `- ${one}`).join("\n"), body].filter(Boolean).join("\n\n")}\n`,
    card: { title, ...(subtitle && { subtitle }), facts, ...(summary && { summary }), ...(picture && { picture }), ...(links && { links }) },
  };
}
/** The first words of a longer text, for a card. */
export const start = (text: string) => line(visible(text).trim().split(/\n\s*\n|\n/)[0]);
