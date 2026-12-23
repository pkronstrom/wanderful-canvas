/** Something in the drawing that can be chosen. `id` is Mermaid's own, such as `n:A` for the node A and `e:A>B` for an arrow. */
export type Part = { id: string; words: string };

/** Wanderful cuts longer words, and a proposal that was cut would lose the end of the file. */
const MOST = 20_000;
const HOW = "To propose a change, end the answer with the whole diagram, changed, in a code block marked diagram. It is drawn as a preview, and the user decides.";

const namesOf = ({ id }: Part) => (/^\w+:(.+)$/.exec(id)?.[1] ?? "").split(">").filter(Boolean);
/** As a word of its own: `A` is not in `AB`. */
const says = (line: string, name: string) => new RegExp(`(?<![\\p{L}\\p{N}_])${name.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "u").test(line);

/** The lines of the source, from 1, that are about a part. */
export function linesOf(source: string, part: Part): number[] {
  const names = namesOf(part);
  const where = (fits: (line: string) => boolean) => source.split(/\r\n?|\n/).flatMap((line, at) => (!line.trimStart().startsWith("%%") && fits(line) ? [at + 1] : []));
  // Notes and the like have only a number, and it is not in the source.
  const named = names.some((one) => !/^[\d.]+$/.test(one)) ? where((line) => names.every((one) => says(line, one))) : [];
  return named.length ? named : part.words ? where((line) => line.includes(part.words)) : [];
}

/** What goes along with a question. Nothing when it would be cut: then the whole file goes along. */
export function wordsFor(source: string, chosen: readonly Part[]): { label: string; text: string } {
  const none = { label: "", text: "" };
  if (!source.trim()) return none;
  if (!chosen.length) return fits({ label: "the whole diagram", text: ["A diagram:", ...asCode(source.trimEnd()), HOW].join("\n") }) ?? none;
  const lines = source.split(/\r\n?|\n/);
  const about = [...new Set(chosen.flatMap((one) => linesOf(source, one)))].sort((a, b) => a - b);
  const list = chosen.map((one) => { const names = namesOf(one).join(" to "); return `- ${one.words}${names && names !== one.words ? ` (${names})` : ""}`; });
  const label = chosen.length === 1 ? `"${chosen[0]!.words.slice(0, 60)}" in the diagram` : `${chosen.length} chosen parts of the diagram`;
  const start = [`The question is about ${chosen.length === 1 ? "this part" : "these parts"} of the diagram, which is a Mermaid file:`, ...list];
  return fits({ label, text: [...start, ...(about.length ? ["", "Lines of the file that name them:", ...asCode(about.map((at) => `${at}: ${lines[at - 1]}`).join("\n"))] : [""]), HOW].join("\n") })
    ?? { label, text: start.join("\n").slice(0, MOST) };
}
/** A question is shown as Markdown, which would run the lines together. */
const asCode = (text: string) => ["```mermaid", text, "```"];
const fits = <T extends { text: string }>(one: T) => (one.text.length <= MOST ? one : undefined);

/** The source that an agent proposed. Nothing when it is empty or was cut. */
export const readProposal = (text: string): string | undefined => (text.trim() && text.length < MOST ? text : undefined);

/** Where a line, from 1, begins and ends in the text. */
export function spanOf(text: string, line: number): [number, number] {
  const lines = text.split("\n");
  const start = lines.slice(0, line - 1).reduce((sum, one) => sum + one.length + 1, 0);
  return [Math.min(start, text.length), Math.min(start + (lines[line - 1]?.length ?? 0), text.length)];
}
