/** The text with one of its checkboxes changed. Nothing when it is not certain which one is meant. `of`: how many are drawn. */
export function tick(text: string, at: number, of: number): string | undefined {
  let fence: string | undefined;
  const found: number[] = [];
  let start = 0;
  for (const line of text.split("\n")) {
    const mark = /^\s*(?:>\s*)*(```+|~~~+)/.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) fence = fence ? undefined : mark;
    const box = !fence && /^(\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)+\[)[ xX]\]\s+\S/.exec(line);
    if (box) found.push(start + box[1]!.length);
    start += line.length + 1;
  }
  const place = found[at];
  if (found.length !== of || place === undefined) return undefined;
  return `${text.slice(0, place)}${text[place] === " " ? "x" : " "}${text.slice(place + 1)}`;
}
