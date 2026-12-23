const LINE_END = /\r\n|[\n\r\v\f\x85\u2028\u2029]/;
/** A passage as Markdown quotes it. */
export const quoted = (words: string) => words.split(LINE_END).map((line) => `> ${line}`.trimEnd()).join("\n");
/** Where a passage is from. A file's name can hold line ends, and what comes after one would count as the user's own words. `plugin`: who chose them, when it was not the user. */
export const sourced = (title: string, plugin?: string) => `> (from “${title.split(LINE_END).join(" ")}”${plugin ? `, as the plugin ${plugin} gives it` : ""})`;
/** A question in two: what it quotes at its start, and the words after that. With no words of its own, the quote is the question. */
export function apart(question: string): { along: string; said: string } {
  const lines = question.split("\n");
  const from = lines.findIndex((line) => line.trim() && !line.startsWith(">"));
  if (from < 1 || !lines[0]!.startsWith(">")) return { along: "", said: question };
  return { along: lines.slice(0, from).map((line) => line.replace(/^> ?/, "")).join("\n").trim(), said: lines.slice(from).join("\n").trim() };
}
