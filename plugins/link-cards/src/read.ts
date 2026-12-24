import type { LinkReader, LinkText } from "../../../src/plugin-api.ts";
import { type BookLink, bookOf, bookText, readAbout, readBooks, sameTitle, unknownBook, type Picture } from "./book.ts";
import { previewOf } from "./page.ts";
import { type PaperLink, paperOf, paperText, readCrossref, readDataCite } from "./paper.ts";
import { type Article, articleOf, readArticle } from "./wikipedia.ts";

type Link = Parameters<LinkReader>[0];
const get = async ({ ask }: Link, what: string, values: Record<string, string>): Promise<unknown> => {
  const answer = await ask(what, values);
  if (!("json" in answer)) throw new Error("The answer was of another kind than expected.");
  return answer.json;
};
const says = (error: unknown) => (error instanceof Error ? error.message : "");

async function wikipedia(link: Link, article: Article): Promise<LinkText | undefined> {
  if (!link.may.includes(article.from)) return undefined;
  return readArticle(await get(link, article.from, { title: article.title }), article, link.may.includes("photo"));
}

/** Open Library sends most covers on to another address, which is not followed. Then another cover of the same book may do, or that of a scan. */
async function pictureOf(link: Link, covers: number[], scans: string[]): Promise<Picture | undefined> {
  const all = [
    ...[...new Set(covers)].slice(0, 3).map((cover) => ({ want: "cover", values: { cover: String(cover) } })),
    ...scans.slice(0, 2).map((scan) => ({ want: "scan", values: { scan } })),
  ];
  for (const { want, values } of all.filter(({ want }) => link.may.includes(want))) {
    // Wanderful remembers the answer, so the card does not ask for it again.
    const works = await link.ask(want, values).then((got) => "mime" in got, () => false);
    if (works) return { want, values };
  }
  return undefined;
}
async function book(link: Link, wanted: BookLink): Promise<LinkText | undefined> {
  if (!link.may.includes("book")) return undefined;
  for (const [at, question] of wanted.questions.entries()) {
    const books = readBooks(await get(link, "book", { question }));
    const found = at ? sameTitle(books, wanted.name) : books[0];
    if (!found) continue;
    // Without what it is about, the rest is still worth having.
    const { about, covers } = link.may.includes("about") ? await get(link, "about", { work: found.work }).then(readAbout, () => readAbout(undefined)) : readAbout(undefined);
    return bookText(found, { about, picture: await pictureOf(link, [found.cover, ...covers].filter(Boolean), found.scans), byTitle: at > 0, link: wanted });
  }
  if (wanted.at === "goodreads") return unknownBook(wanted);
  throw new Error("Open Library does not know this book.");
}

async function paper(link: Link, wanted: PaperLink): Promise<LinkText | undefined> {
  const { doi, arxiv } = wanted;
  const { may } = link;
  let missing = false;
  if (!arxiv && may.includes("article")) {
    try {
      const found = readCrossref(await get(link, "article", { doi }));
      if (!found) throw new Error("Crossref sent something else than expected.");
      return paperText(found, wanted, "Crossref");
    } catch (error) {
      // Each paper is in one of the two, and only its number says which. Any other trouble is worth a word.
      if (!/\(404\)/.test(says(error))) throw error;
      missing = true;
    }
  }
  if (!may.includes("preprint")) {
    if (missing) throw new Error("Crossref does not know this paper. DataCite may, when it is allowed in Settings.");
    return undefined;
  }
  try {
    const found = readDataCite(await get(link, "preprint", { doi }));
    if (!found) throw new Error("DataCite sent something else than expected.");
    return paperText(found, wanted, "DataCite");
  } catch (error) {
    if (/\(404\)/.test(says(error))) throw new Error(missing ? "Neither Crossref nor DataCite knows this paper." : "DataCite does not know this paper.");
    throw error;
  }
}

/** Any page, when nothing more is known about it. */
async function page(link: Link): Promise<LinkText | undefined> {
  if (!link.types?.includes("page") || !link.may.includes("page")) return undefined;
  // A page that cannot be read is an ordinary link, and Wanderful says itself what went wrong.
  return get(link, "page", {}).then((data) => previewOf(data, "page"), () => undefined);
}

async function known(link: Link): Promise<LinkText | undefined> {
  const { types = [] } = link;
  const url = new URL(link.address);
  const article = types.includes("wikipedia") && articleOf(url);
  if (article) return wikipedia(link, article);
  const wanted = types.includes("book") && bookOf(url);
  if (wanted) return book(link, wanted);
  const one = types.includes("paper") && paperOf(url);
  return one ? paper(link, one) : undefined;
}
const read: LinkReader = async (link) => (await known(link)) ?? page(link);
export default read;
