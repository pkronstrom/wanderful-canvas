import { marked } from "marked";

/** Which boxes are checked, as they are drawn. */
const drawn = (text: string) => {
  const all: boolean[] = [];
  marked.walkTokens(marked.lexer(text, { gfm: true }), (token) => { if (token.type === "list_item" && token.task) all.push(!!token.checked); });
  return all;
};

/** The text with one of its checkboxes changed. Nothing when it is not certain which one is meant. `of`: how many are drawn. */
export function tick(text: string, at: number, of: number): string | undefined {
  let fence: string | undefined;
  const found: number[] = [];
  let start = 0;
  for (const line of text.split("\n")) {
    const mark = /^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)*(```+|~~~+)/.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) fence = fence ? undefined : mark;
    const box = !fence && /^(\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)+\[)[ xX]\]\s+\S/.exec(line);
    if (box) found.push(start + box[1]!.length);
    start += line.length + 1;
  }
  const place = found[at];
  if (found.length !== of || place === undefined) return undefined;
  const next = `${text.slice(0, place)}${text[place] === " " ? "x" : " "}${text.slice(place + 1)}`;
  // Lines are read here in a simpler way than they are drawn. Only the box that was meant may have changed.
  const [before, after] = [drawn(text), drawn(next)];
  return after.length === of && before.length === of && after.every((on, i) => (on !== before[i]) === (i === at)) ? next : undefined;
}
