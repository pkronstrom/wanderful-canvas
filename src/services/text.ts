import { plain } from "../parse.ts";
import type { Piece } from "./client.ts";

/** A part of the sound that was heard. `by`: which service did it. */
export type Heard = { at: number; length: number; by: string; pieces: Piece[] };

/** Everything after this is ours. What is said has no headings of its own, so the last one of these is the real one. */
export const HEADING = "## What is said";
const HEADING_EACH = 300;
const PARAGRAPH = 45;
const LONG = 700;

export const clock = (time: number) => {
  const at = Math.floor(time), pad = (value: number) => String(value).padStart(2, "0");
  return at >= 3600 ? `${Math.floor(at / 3600)}:${pad(Math.floor(at / 60) % 60)}:${pad(at % 60)}` : `${Math.floor(at / 60)}:${pad(at % 60)}`;
};
const oneLine = (text: string) => text.replace(/[\p{Cc}\s]+/gu, " ").trim();

/** Paragraphs of words without times: they end where a sentence does. */
function paragraphs(text: string): string[] {
  const all: string[] = [];
  for (const sentence of oneLine(text).split(/(?<=[.!?…])\s+/)) {
    if (!all.length || all.at(-1)!.length + sentence.length > LONG) all.push(sentence);
    else all.push(`${all.pop()} ${sentence}`);
  }
  return all.filter(Boolean);
}

/** The text of the whole sound, with a heading for each five minutes, or for each part when the service does not say when something is said. */
export function written(parts: readonly Heard[], date: string): string {
  const by = [...new Set(parts.map((one) => one.by))].map(plain).join(" and ");
  const lines: string[] = [HEADING, `All of it, written down by a machine (${by}) on ${date}. Names and numbers in it can be wrong, and it does not say who is speaking.`];
  let heading = -Infinity;
  const head = (at: number) => { heading = at; lines.push(`### ${clock(at)}`); };
  let open: { at: number; words: string[] } | undefined;
  const close = () => {
    if (open) lines.push(`${clock(open.at)} ${plain(oneLine(open.words.join(" ")))}`);
    open = undefined;
  };
  for (const { at, pieces } of parts) {
    if (pieces.length && pieces.every((one) => one.at === undefined)) {
      close();
      head(at);
      lines.push(...paragraphs(pieces.map(({ text }) => text).join(" ")).map(plain));
      continue;
    }
    for (const piece of pieces) {
      const when = at + (piece.at ?? 0);
      if (when - heading >= HEADING_EACH) { close(); head(when); }
      if (open && when - open.at >= PARAGRAPH) close();
      open = open ? { at: open.at, words: [...open.words, piece.text] } : { at: when, words: [piece.text] };
    }
  }
  close();
  if (lines.length === 2) lines.push("Nothing that is said was found in it.");
  return `${lines.join("\n\n")}\n`;
}

/** What is said, in a text that has it already. */
export const saidIn = (text: string): string | undefined => {
  const at = `\n${text}`.lastIndexOf(`\n${HEADING}\n`);
  return at < 0 ? undefined : text.slice(at);
};
/** The facts of a text, with what is said below them. */
export const joined = (text: string, said: string): string => {
  const old = saidIn(text);
  return `${(old === undefined ? text : text.slice(0, -old.length)).trimEnd()}\n\n${said}`.trimStart();
};
