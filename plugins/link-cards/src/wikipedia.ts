// Articles of Wikipedia, as its own service gives them: plain text with the headings of the article.
import { isObject, line, list, object, plain, start, textOf, visible, words } from "./words.ts";

const LANGUAGES = { en: "english", fi: "finnish" } as const;
export type Article = { from: (typeof LANGUAGES)[keyof typeof LANGUAGES]; title: string };

export function articleOf({ hostname, pathname }: URL): Article | undefined {
  const [, language] = /^(en|fi)\.(?:m\.)?wikipedia\.org$/.exec(hostname) ?? [];
  const [, name] = /^\/wiki\/([^/].*)$/.exec(pathname) ?? [];
  if (!language || !name) return undefined;
  try {
    const title = decodeURIComponent(name).replaceAll("_", " ").trim();
    // It would be more than one article.
    return title && !title.includes("|") ? { from: LANGUAGES[language as keyof typeof LANGUAGES], title } : undefined;
  } catch {
    return undefined;
  }
}

/** The values for the picture's address. It is asked for as such, so that nothing but a picture there can be meant. */
export function photoOf(source: unknown): Record<string, string> | undefined {
  const url = URL.parse(words(source));
  if (!url || !/^(thumb|upload)\.wikimedia\.org$/.test(url.hostname)) return undefined;
  const [, project, a, ab, file, size] = /^\/wikipedia\/([a-z]+)\/thumb\/(\w)\/(\w\w)\/([^/]+)\/([^/]+)$/.exec(url.pathname) ?? [];
  if (!project || !a || !ab || !file || !size) return undefined;
  try {
    return { project, a, ab, file: decodeURIComponent(file), size: decodeURIComponent(size) };
  } catch {
    return undefined;
  }
}

/** Headings of the article become headings here. One with nothing below it, such as a list of links that is left out, goes away. */
export function bodyOf(extract: string): string {
  const parts: { heading: string; level: number; text: string }[] = [{ heading: "", level: 0, text: "" }];
  for (const one of visible(extract).split("\n")) {
    const [, marks, heading] = /^(={2,6}) (.+) \1$/.exec(one) ?? [];
    if (marks && heading) parts.push({ heading, level: marks.length, text: "" });
    else parts.at(-1)!.text += `${plain(one)}\n`;
  }
  const full = (at: number): boolean => {
    if (parts[at]!.text.trim()) return true;
    for (let next = at + 1; next < parts.length && parts[next]!.level > parts[at]!.level; next++) if (parts[next]!.text.trim()) return true;
    return false;
  };
  return parts.flatMap(({ heading, level, text }, at) => (full(at) ? [...(heading ? [`${"#".repeat(level)} ${plain(heading.trim())}`] : []), text.trim().replace(/\n+/g, "\n\n")] : [])).filter(Boolean).join("\n\n");
}

/** Nothing for pages that are no articles, such as lists of changes. */
export function readArticle(raw: unknown, { from }: Article, photo: boolean) {
  const [page] = list(object(object(raw).query).pages);
  if (!page) throw new Error("Wikipedia sent something else than expected.");
  if (page.missing === true) throw new Error("Wikipedia has no article with this name.");
  const [title, extract] = [line(page.title), words(page.extract)];
  if (page.ns !== 0 || !title || !extract.trim()) return undefined;
  const values = photo && isObject(page.thumbnail) ? photoOf(page.thumbnail.source) : undefined;
  return textOf({
    kind: `Article in the ${from === "english" ? "English" : "Finnish"} Wikipedia`, title, subtitle: line(page.description), facts: [], summary: start(extract),
    more: ["Text from Wikipedia, licence CC BY-SA 4.0. Tables, notes and lists of sources are not here."],
    address: `https://${from === "english" ? "en" : "fi"}.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
    body: bodyOf(extract), ...(values && { picture: { want: "photo", values } }),
  });
}
