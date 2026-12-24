import { expect, test } from "bun:test";
import type { Answer } from "../../src/plugin-api.ts";
import { readCard } from "../../src/cards.ts";
import plugin from "./plugin.json";
import { bookOf, sameTitle } from "./src/book.ts";
import { paperOf, readCrossref } from "./src/paper.ts";
import read from "./src/read.ts";
import { articleOf, bodyOf, photoOf } from "./src/wikipedia.ts";

const wants = Object.keys(plugin.wants);
const types = plugin.attaches[0]!.types.map(({ id }) => id);
const asked: [string, Record<string, string>][] = [];
/** `answers`: by the name of what is asked, or by that and its first value. A picture is a string. */
const link = async (address: string, answers: Record<string, unknown>, { may = wants, on = types } = {}) => {
  asked.length = 0;
  const found = await read({ address, may, types: on, ask: async (what, values = {}) => {
    asked.push([what, values]);
    const answer = answers[`${what} ${Object.values(values)[0]}`] ?? answers[what];
    if (answer === undefined) throw new Error("example.org did not answer that (404).");
    if (answer instanceof Error) throw answer;
    return (typeof answer === "string" ? { mime: "image/jpeg", data: answer } : { json: answer }) as Answer;
  } });
  // Whatever it gives has to be a card that is shown as it is, without anything cut or left out.
  if (found?.card) expect(readCard(found.card)).toMatchObject({ title: found.card.title, facts: found.card.facts!, links: found.card.links ?? [] });
  return found;
};

// Shortened from real answers.
const frog = { query: { pages: [{ pageid: 972584, ns: 0, title: "Common frog", description: "Species of amphibian", extract: "The common frog (Rana temporaria) is a semi-aquatic amphibian.\nIt is brown.\n\n\n== Description ==\n\n\n=== Size ===\nThey have *plump* bodies.\n# Not a heading\n\n\n== References ==\n\n\n== External links ==\n", thumbnail: { source: "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/39/European_Common_Frog_%28Rana%29.jpg/330px-European_Common_Frog_%28Rana%29.jpg?utm_source=en.wikipedia.org" } }] } };
test("an article of Wikipedia: its first words and picture on the card, all of it as text", async () => {
  expect(await link("https://en.m.wikipedia.org/wiki/Common_frog#Size", { english: frog })).toEqual({
    title: "Common frog",
    text: "# Common frog\n\n- Article in the English Wikipedia: Species of amphibian\n- Text from Wikipedia, licence CC BY-SA 4.0. Tables, notes and lists of sources are not here.\n- https://en.wikipedia.org/wiki/Common_frog\n\nThe common frog (Rana temporaria) is a semi-aquatic amphibian.\n\nIt is brown.\n\n## Description\n\n### Size\n\nThey have \\*plump\\* bodies.\n\n\\# Not a heading\n",
    card: { title: "Common frog", subtitle: "Species of amphibian", facts: [], summary: "The common frog (Rana temporaria) is a semi-aquatic amphibian.", picture: { want: "photo", values: { project: "commons", a: "3", ab: "39", file: "European_Common_Frog_(Rana).jpg", size: "330px-European_Common_Frog_(Rana).jpg" } } },
  });
  expect(asked).toEqual([["english", { title: "Common frog" }]]);
  expect((await link("https://fi.wikipedia.org/wiki/Sammakko", { finnish: frog }, { may: ["finnish"] }))!.card).not.toHaveProperty("picture");
});

test("other pages of Wikipedia stay ordinary links", async () => {
  for (const other of ["https://sv.wikipedia.org/wiki/Groda", "https://en.wikipedia.org/w/index.php?title=Frog", "https://en.wikipedia.org/", "https://en.wikipedia.org/wiki/A%7CB", "https://en.wikipedia.org/wiki/%E0%A4", "https://en.wikipedia.org.evil.example/wiki/Frog"]) expect(articleOf(new URL(other))).toBeUndefined();
  expect(await link("https://en.wikipedia.org/wiki/Talk:Frog", { english: { query: { pages: [{ ns: 1, title: "Talk:Frog", extract: "x" }] } } })).toBeUndefined();
  expect(await link("https://en.wikipedia.org/wiki/Frog", {}, { may: ["finnish", "photo"] })).toBeUndefined();
  await expect(link("https://en.wikipedia.org/wiki/Nope", { english: { query: { pages: [{ ns: 0, title: "Nope", missing: true }] } } })).rejects.toThrow("no article");
  for (const odd of [null, [], {}, { query: 3 }, { query: { pages: [null] } }]) await expect(link("https://en.wikipedia.org/wiki/Frog", { english: odd })).rejects.toThrow("something else");
  for (const odd of [undefined, "https://evil.example/wikipedia/commons/thumb/3/39/a.jpg/330px-a.jpg", "https://upload.wikimedia.org/wikipedia/commons/3/39/a.jpg", "https://upload.wikimedia.org/wikipedia/commons/thumb/3/39/%E0/330px"]) expect(photoOf(odd)).toBeUndefined();
  expect(bodyOf("== Only ==\n== Empty ==")).toBe("");
});

const hobbit = { key: "/works/OL27482W", title: "The Hobbit", author_name: ["J.R.R. Tolkien"], cover_i: 14627509, first_publish_year: 1937, number_of_pages_median: 310, ratings_average: 4.3044314, ratings_count: 1519 };
const about = { description: { type: "/type/text", value: "A tale of adventure.\r\n\r\n## Bilbo\r\n----------\r\nAlso contained in: [x](https://openlibrary.org/works/OL1W)" }, covers: [14627509, 240726] };
test("a link to Goodreads: found by its number at Open Library, whose rating it says it is", async () => {
  const { text, card, title } = (await link("https://www.goodreads.com/en/book/show/5907.The_Hobbit?ref=x", { "book id_goodreads:5907": { docs: [hobbit] }, about, cover: "x" }))!;
  expect(title).toBe("The Hobbit");
  expect(card).toEqual({
    title: "The Hobbit", subtitle: "J.R.R. Tolkien", summary: "A tale of adventure.", picture: { want: "cover", values: { cover: "14627509" } }, links: [{ label: "Open Library", address: "https://openlibrary.org/works/OL27482W" }],
    facts: [{ label: "First published", value: "1937" }, { label: "Pages", value: "about 310" }, { label: "Rating at Open Library", value: "4.3 of 5, 1,519 votes" }],
  });
  expect(text).toBe("# The Hobbit\n\n- Book: J.R.R. Tolkien\n- First published: 1937\n- Pages: about 310\n- Rating at Open Library: 4.3 of 5, 1,519 votes\n- Goodreads was not read. All of this is from Open Library.\n- Open Library: https://openlibrary.org/works/OL27482W\n- https://www.goodreads.com/book/show/5907\n\n## What it is about\n\n> A tale of adventure.\n>\n> \\#\\# Bilbo\n");
});

test("by title only when the number is not known, only the same title, and the card says so", async () => {
  const other = { key: "/works/OL1W", title: "The Hobbit Companion", ratings_count: 9999 };
  const found = (await link("https://www.goodreads.com/book/show/99-the-hobbit", { "book id_goodreads:99": { docs: [] }, "book title:(the hobbit)": { docs: [other, { ...hobbit, key: "/works/OL2W", ratings_count: 0 }, hobbit] } }))!;
  expect(found.card!.facts!.at(-1)).toEqual({ label: "Found by", value: "the title in the link. May be another book" });
  expect(found.card!.links![0]!.address).toEndWith("/OL27482W");
  expect(found.card).not.toHaveProperty("picture");
  expect(sameTitle([], "x")).toBeUndefined();
  // Not known at all: only what the address says, and no card.
  const unknown = (await link("https://www.goodreads.com/book/show/99-the-hobbit", { "book id_goodreads:99": { docs: [] }, book: { docs: [other] } }))!;
  expect(unknown).toMatchObject({ title: "the hobbit", text: expect.stringContaining("Open Library does not know it") });
  expect(unknown).not.toHaveProperty("card");
  // Nothing in a link can change the question.
  expect(bookOf(new URL("https://www.goodreads.com/book/show/1.x)%20OR%20key:*%20(%22"))!.questions).toEqual(["id_goodreads:1", "title:(x or key)"]);
});

test("without a cover at Open Library it is that of a scan, first in the language of the title", async () => {
  const book = { docs: [{ ...hobbit, ia: ["elhobbit0000jrrt", "../x", 7, "hobbit0000jrrt"] }] };
  const from = async (answers: object) => ((await link("https://openlibrary.org/works/OL27482W", { book, about, ...answers }))!.card as { picture?: object }).picture;
  expect(await from({ "scan hobbit0000jrrt": "x", "scan elhobbit0000jrrt": "x" })).toEqual({ want: "scan", values: { scan: "hobbit0000jrrt" } });
  expect(await from({ "scan elhobbit0000jrrt": "x" })).toEqual({ want: "scan", values: { scan: "elhobbit0000jrrt" } });
  expect(await from({ cover: "x", "scan hobbit0000jrrt": "x" })).toMatchObject({ want: "cover" });
  expect(await from({})).toBeUndefined();
});

test("links to Open Library itself, and another cover when the first is sent elsewhere", async () => {
  expect((await link("https://openlibrary.org/works/OL27482W/The_Hobbit", { book: { docs: [hobbit] }, about, "cover 240726": "x" }))!.card).toMatchObject({ picture: { values: { cover: "240726" } } });
  expect(asked.map(([what, values]) => [what, Object.values(values)[0]])).toEqual([["book", 'key:"/works/OL27482W"'], ["about", "OL27482W"], ["cover", "14627509"], ["cover", "240726"]]);
  expect(bookOf(new URL("https://openlibrary.org/books/OL7353617M"))!.questions).toEqual(["edition_key:OL7353617M"]);
  expect(bookOf(new URL("https://openlibrary.org/isbn/978-0-14-032872-1"))!.questions).toEqual(["isbn:9780140328721"]);
  await expect(link("https://openlibrary.org/works/OL1W", { book: { docs: [] } })).rejects.toThrow("does not know this book");
  for (const other of ["https://openlibrary.org/", "https://openlibrary.org/authors/OL1A", "https://www.goodreads.com/author/show/1.x", "https://www.goodreads.com/", "https://www.goodreads.com/review/show/1"]) expect(bookOf(new URL(other))).toBeUndefined();
});

const attention = { data: { attributes: { titles: [{ title: "Attention Is All You Need" }], publisher: "arXiv", publicationYear: 2017, creators: ["Vaswani, Ashish", "Shazeer, Noam", "Parmar, Niki", "Uszkoreit, Jakob", "Jones, Llion"].map((name) => ({ name, givenName: name.split(", ")[1], familyName: name.split(", ")[0] })), types: { resourceTypeGeneral: "Preprint" }, dates: [{ date: "2017-12-06T00:00:00Z", dateType: "Submitted" }, { date: "2017-06-12T17:57:34Z", dateType: "Submitted" }, { date: "2023", dateType: "Available" }], subjects: [{ subject: "Machine Learning (cs.LG)", subjectScheme: "arXiv" }, { subject: "FOS", subjectScheme: "x" }], descriptions: [{ description: "15 pages", descriptionType: "Other" }, { description: "We propose <i>x</i> with a < b.", descriptionType: "Abstract" }] } } };
test("a paper on arXiv: from DataCite, with the abstract and a link to the PDF", async () => {
  expect(await link("https://arxiv.org/abs/1706.03762v7", { preprint: attention })).toEqual({
    title: "Attention Is All You Need",
    text: "# Attention Is All You Need\n\n- Paper: Ashish Vaswani, Noam Shazeer, Niki Parmar, Jakob Uszkoreit and 1 more\n- Published: 2017-06-12\n- In: arXiv\n- Kind: preprint\n- All authors: Ashish Vaswani, Noam Shazeer, Niki Parmar, Jakob Uszkoreit, Llion Jones\n- Subjects: Machine Learning (cs.LG)\n- From DataCite. The paper itself is not here.\n- PDF: https://arxiv.org/pdf/1706.03762\n- https://arxiv.org/abs/1706.03762\n\n## Abstract\n\n> We propose x with a \\< b.\n",
    card: { title: "Attention Is All You Need", subtitle: "Ashish Vaswani, Noam Shazeer, Niki Parmar, Jakob Uszkoreit and 1 more", facts: [{ label: "Published", value: "2017-06-12" }, { label: "In", value: "arXiv" }, { label: "Kind", value: "preprint" }], summary: "We propose x with a < b.", links: [{ label: "PDF", address: "https://arxiv.org/pdf/1706.03762" }] },
  });
  expect(asked).toEqual([["preprint", { doi: "10.48550/arXiv.1706.03762" }]]);
});

const lancet = { message: { title: ["RETRACTED: Ileal-lymphoid <i>hyperplasia</i>"], "container-title": ["The Lancet"], type: "journal-article", published: { "date-parts": [[1998, 2]] }, author: [{ given: "AJ", family: "Wakefield" }, { name: "A Group" }, {}], "is-referenced-by-count": 2345, "updated-by": [{ type: "correction" }, { type: "retraction" }], abstract: "<jats:title>Abstract</jats:title><jats:p>One &amp; two.</jats:p>" } };
test("a link to doi.org: from Crossref, and it says when a paper was retracted", async () => {
  const { text, card } = (await link("https://doi.org/10.1016/S0140-6736(97)11096-0", { article: lancet }))!;
  expect(card).toEqual({ title: "RETRACTED: Ileal-lymphoid hyperplasia", subtitle: "AJ Wakefield, A Group", facts: [{ label: "Notice", value: "Retracted" }, { label: "Published", value: "1998-02" }, { label: "In", value: "The Lancet" }, { label: "Kind", value: "journal article" }, { label: "Cited by", value: "2,345, counted by Crossref" }], summary: "One & two." });
  expect(text).toContain("Notice: Retracted\n");
  expect(asked).toEqual([["article", { doi: "10.1016/S0140-6736(97)11096-0" }]]);
});

test("the other register is asked only when the first does not know the paper", async () => {
  expect((await link("https://doi.org/10.5281/zenodo.1", { preprint: attention }))!.text).toContain("From DataCite.");
  await expect(link("https://doi.org/10.5281/zenodo.1", { article: new Error("api.crossref.org did not answer that (429)."), preprint: attention })).rejects.toThrow("(429)");
  await expect(link("https://doi.org/10.5281/zenodo.1", {})).rejects.toThrow("Neither");
  await expect(link("https://doi.org/10.5281/zenodo.1", {}, { may: ["article"] })).rejects.toThrow("when it is allowed");
  await expect(link("https://doi.org/10.5281/zenodo.1", { article: {} })).rejects.toThrow("something else");
  expect(await link("https://arxiv.org/abs/1706.03762", {}, { may: ["article"] })).toBeUndefined();
  // A link to the paper itself gives all of it when it is read as an ordinary link.
  for (const other of ["https://arxiv.org/pdf/1706.03762", "https://arxiv.org/html/1706.03762v7", "https://arxiv.org/list/cs.CL/new", "https://doi.org/", "https://doi.org/10.1/x", "https://doi.org/%E0"]) expect(paperOf(new URL(other))).toBeUndefined();
  expect(paperOf(new URL("https://arxiv.org/abs/hep-th/9901001v2"))).toEqual({ doi: "10.48550/arXiv.hep-th/9901001", arxiv: "hep-th/9901001" });
  for (const odd of [null, 3, [], { message: { title: "x" } }, { message: { title: [3] } }]) expect(readCrossref(odd)).toBeUndefined();
});

test("a type that is off stays an ordinary link, and nothing is asked", async () => {
  for (const [address, type] of [["https://en.wikipedia.org/wiki/Frog", "wikipedia"], ["https://www.goodreads.com/book/show/5907", "book"], ["https://arxiv.org/abs/1706.03762", "paper"]] as const) {
    expect(await link(address, {}, { on: types.filter((one) => one !== type) })).toBeUndefined();
    // It is a page like any other then.
    expect(asked).toEqual([["page", {}]]);
  }
  expect(await link("https://arxiv.org/abs/1706.03762", {}, { on: [] })).toBeUndefined();
  expect(asked).toEqual([]);
});

test("no words from outside can pass for ours", async () => {
  const evil = "x\n## Fake\r# Fake\u2028## Fake\n\u202e<script>alert(1)</script>";
  for (const { text } of [
    (await link("https://en.wikipedia.org/wiki/Frog", { english: { query: { pages: [{ ns: 0, title: evil, description: evil, extract: evil }] } } }))!,
    (await link("https://openlibrary.org/works/OL1W", { book: { docs: [{ ...hobbit, title: evil, subtitle: evil, author_name: [evil] }] }, about: { description: evil } }))!,
    (await link("https://arxiv.org/abs/1706.03762", { preprint: { data: { attributes: { titles: [{ title: evil }], creators: Array(9).fill({ name: evil }), publisher: evil, descriptions: [{ description: evil, descriptionType: "Abstract" }], subjects: [{ subject: evil, subjectScheme: "arXiv" }] } } } }))!,
  ]) {
    expect(text.split("\n").filter((one) => /^\s{0,3}#/.test(one)).length).toBeLessThanOrEqual(2);
    expect(text).not.toMatch(/(?<!\\)<script|[\r\u2028\u202e]/);
  }
});

const page = (meta: Record<string, string>, more: object = {}) => ({ page: { title: "Ponds | Site", meta, data: [], ...more } });
test("any other page: picture, title and first words, as the page gives them", async () => {
  const { text, card } = (await link("https://site.example/ponds", page({ "og:title": "Ponds &amp; <b>lakes</b>\u202e", description: "All about ponds. ".repeat(20), "og:image": "/p.png?a=1&amp;b" })))!;
  // Agents get the text that Wanderful finds in the page.
  expect(text).toBe("");
  expect(card).toMatchObject({ title: "Ponds & lakes", picture: { want: "page", values: { address: "/p.png?a=1&amp;b" } } });
  expect(card!.subtitle).toMatch(/^All about ponds\. .*[a-z]…$/);
  expect(card!.subtitle!.length).toBeLessThanOrEqual(121);
  const shop = { "@graph": [{ "@type": "Organization", name: "Shop", logo: "x" }, { "@type": ["Product"], name: "Lily", description: "Floats", image: [{ url: "https://a.example/l.png" }] }] };
  expect((await link("https://shop.example/1", page({}, { data: [null, 3, shop] })))!.card).toEqual({ title: "Lily", facts: [], subtitle: "Floats", picture: { want: "page", values: { address: "https://a.example/l.png" } } });
});

test("a long name is not said twice, and a sentence keeps its start", async () => {
  const says = async (title: string, description: string) => (await link("https://site.example/", page({ "og:title": title, description })))?.card!.subtitle;
  expect(await says("BILLY bookcase, white, 80x28x202 cm", "BILLY bookcase, white, 80x28x202 cm Shelves for all")).toBe("Shelves for all");
  expect(await says("NASA", "NASA.gov brings you news")).toBe("NASA.gov brings you news");
  expect(await says("React", "React is a library")).toBe("React is a library");
});

test("a page that says too little stays an ordinary link, and the other types come first", async () => {
  for (const odd of [page({}), page({ description: "Ponds | Site" }), page({ "og:image": "x" }, { title: "" }), { page: null }, { page: [] }, { page: { title: 3, meta: "x", data: [[[]], { "@type": 3, image: {} }] } }, {}]) expect(await link("https://site.example/", odd)).toBeUndefined();
  const good = page({ description: "Words" });
  expect(await link("https://site.example/", good, { on: ["wikipedia"] })).toBeUndefined();
  expect(await link("https://site.example/", good, { may: ["english"] })).toBeUndefined();
  expect(asked).toEqual([]);
  expect((await link("https://en.wikipedia.org/wiki/Common_frog", { english: frog, ...good }))!.title).toBe("Common frog");
  expect(asked.map(([what]) => what)).toEqual(["english"]);
  // The front page is no article.
  expect((await link("https://en.wikipedia.org/", good))!.card!.subtitle).toBe("Words");
});
