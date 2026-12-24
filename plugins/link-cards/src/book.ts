// Books, as Open Library knows them. Goodreads does not allow programs to read its pages, so of a link there only the address itself is used.
import { count, type Fact, grouped, line, list, names, object, quoted, some, start, textOf, words } from "./words.ts";

/** `questions`: for the search of Open Library, the most certain first. `name`: the title as it stands in the link. `address`: that of the page, without anything more. */
export type BookLink = { address: string; at: "openlibrary" | "goodreads"; questions: string[]; name: string };

export function bookOf({ hostname, pathname }: URL): BookLink | undefined {
  if (/^(www\.)?openlibrary\.org$/.test(hostname)) {
    const [, work, edition, isbn] = /^\/(?:works\/(OL\d+W)|books\/(OL\d+M)|isbn\/([\dXx-]{10,17}))(?:\/[^/]*)?\/?$/.exec(pathname) ?? [];
    const question = work ? `key:"/works/${work}"` : edition ? `edition_key:${edition}` : isbn ? `isbn:${isbn.replaceAll("-", "")}` : undefined;
    return question ? { address: "", at: "openlibrary", questions: [question], name: "" } : undefined;
  }
  if (!/^(www\.)?goodreads\.com$/.test(hostname)) return undefined;
  const [, id, slug = ""] = /^\/(?:[a-z]{2}\/)?book\/show\/(\d{1,12})(?:[.-]([^/]*))?\/?$/.exec(pathname) ?? [];
  if (!id) return undefined;
  let name = "";
  try {
    // Only letters and digits go into the question, so that nothing in a link can change what is asked.
    name = decodeURIComponent(slug).replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 150);
  } catch {}
  return { address: `https://www.goodreads.com/book/show/${id}`, at: "goodreads", questions: [`id_goodreads:${id}`, ...(name ? [`title:(${name.toLowerCase()})`] : [])], name };
}

/** What the card asks for as its picture. */
export type Picture = { want: string; values: Record<string, string> };
export type Book = { work: string; title: string; subtitle: string; by: string[]; year: number; pages: number; rating: number; votes: number; cover: number; scans: string[] };
/** The numbers of its scans at the Internet Archive. They begin with the title, so those in this language come before translations. */
export const scansOf = (raw: unknown, title: string): string[] => {
  const start = tight(title.replace(/^(the|an?) /i, "")).slice(0, 12);
  return (Array.isArray(raw) ? raw : []).filter((one): one is string => typeof one === "string" && /^[\w.-]{3,100}$/.test(one)).sort((a, b) => Number(b.startsWith(start)) - Number(a.startsWith(start)));
};
export const readBooks = (raw: unknown): Book[] => list(object(raw).docs).flatMap((one) => {
  const [, work] = /^\/works\/(OL\d+W)$/.exec(words(one.key)) ?? [];
  const title = line(one.title);
  return work && title ? [{ work, title, subtitle: line(one.subtitle), by: names(one.author_name), year: count(one.first_publish_year), pages: count(one.number_of_pages_median), rating: count(one.ratings_average), votes: count(one.ratings_count), cover: count(one.cover_i), scans: scansOf(one.ia, title) }] : [];
});
// Not "NFKC": it needs a file of the system that a sealed script cannot read, and ends the script.
const simple = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Links often leave out marks inside words, and have a second title at the end. */
const tight = (text: string) => simple(text).replaceAll(" ", "");
/** The book with this title that most people have rated. Several books can have the same title. */
export const sameTitle = (books: Book[], name: string) => books.filter(({ title, subtitle }) => [title, `${title} ${subtitle}`].some((one) => tight(one) === tight(name))).sort((a, b) => b.votes - a.votes)[0];

/** What it is about, and the numbers of its covers. A long description often ends with a list of links. */
export function readAbout(raw: unknown): { about: string; covers: number[] } {
  const { description, covers } = object(raw);
  const all = words(description) || words(object(description).value);
  return { about: all.split(/\n\s*-{3,}/)[0]!.trim().slice(0, 20_000), covers: Array.isArray(covers) ? covers.map(count).filter(Boolean) : [] };
}

export function bookText(book: Book, { about, picture, byTitle, link }: { about: string; picture?: Picture; byTitle: boolean; link: BookLink }) {
  const { title, subtitle, by, year, pages, rating, votes, work } = book;
  const facts: Fact[] = [
    { label: "First published", value: year ? String(year) : "" },
    { label: "Pages", value: pages ? `about ${pages}` : "" },
    { label: "Rating at Open Library", value: rating && votes ? `${rating.toFixed(1)} of 5, ${grouped(votes)} ${votes === 1 ? "vote" : "votes"}` : "" },
    { label: "Found by", value: byTitle ? "the title in the link. May be another book" : "" },
  ];
  const page = `https://openlibrary.org/works/${work}`;
  return textOf({
    kind: "Book", title: subtitle ? `${title}: ${subtitle}` : title, subtitle: some(by, 3), facts, summary: start(about), more: link.at === "goodreads" ? ["Goodreads was not read. All of this is from Open Library."] : ["From Open Library."],
    address: link.address || page, body: about ? `## What it is about\n\n${quoted(about)}` : "", ...(picture && { picture }),
    ...(link.at === "goodreads" && { links: [{ label: "Open Library", address: page }] }),
  });
}
/** Something to go by, without a card, when Open Library does not know the book. */
export const unknownBook = ({ name, address }: BookLink) => ({
  title: name || "A book on Goodreads",
  text: `# ${name || "A book on Goodreads"}\n\nA book on Goodreads. The name is only from the address.\nOpen Library does not know it, and Goodreads does not allow programs to read its pages.\n${address}\n`,
});
