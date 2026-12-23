const LINE_END = /\r\n|[\n\r\v\f\x85\u2028\u2029]/;
/** A passage as Markdown quotes it. */
export const quoted = (words: string) => words.split(LINE_END).map((line) => `> ${line}`.trimEnd()).join("\n");
/** Where a passage is from. A file's name can hold line ends, and what comes after one would count as the user's own words. */
export const sourced = (title: string) => `> (from “${title.split(LINE_END).join(" ")}”)`;
