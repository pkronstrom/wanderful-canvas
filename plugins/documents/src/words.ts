const line = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 200) : "");
const plain = (text: string) => text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");

/** What a document says about itself. Many say nothing, or only what the program put there. */
export function headOf({ title, author }: Record<string, unknown>, name: string): { title: string; about: string } {
  const said = line(title);
  return { title: `# ${plain(said && !/^(untitled|document\d*|presentation\d*)$/i.test(said) ? said : name.replace(/\.[^.]+$/, ""))}`, about: line(author) && `By ${plain(line(author))}` };
}

/** Markdown without what only leads somewhere inside the document: names of places, links between chapters, and pictures, which are not here. */
export function tidy(markdown: string): string {
  let code = false;
  return markdown
    .replace(/^---\n(?:[^\n]*\n)*?---\n/, (front) => (/^---\n(\s*[\w:-]+:.*\n)+---\n$/.test(front) ? "" : front))
    .split("\n")
    .map((one) => {
      if (/^\s*(```|~~~)/.test(one)) code = !code;
      if (code) return one;
      const words = one
        .replace(/<a id="[^"]*"><\/a>/g, "")
        .replace(/!\[((?:\\.|[^\]\\])*)\]\((?!https?:)[^)\s]*(?:\s+"[^"]*")?\)/g, (_, about: string) => (about.trim() ? `(Picture: ${about.trim()})` : ""))
        .replace(/(?<!!)\[((?:\\.|[^\]\\])*)\]\((?!https?:|mailto:)[^)\s]*(?:\s+"[^"]*")?\)/g, "$1")
        .replace(/<\/?u>/g, "");
      return /^#{1,6} /.test(words) ? words.replace(/\s*\{#[^}]*\}\s*$/, "").replace(/<br\s*\/?>/g, " ").replace(/\s+/g, " ").trimEnd() : words;
    })
    .filter((one) => !/^#{1,6}$/.test(one.trim()))
    .join("\n")
    .replace(/^(\s*---\s*\n)+/, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
