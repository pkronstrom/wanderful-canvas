// @bun
// src/words.ts
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var object = (value) => isObject(value) ? value : {};
var list = (value) => Array.isArray(value) ? value.filter(isObject) : [];
var words = (value) => typeof value === "string" ? value : "";
var count = (value) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
var names = (value) => Array.isArray(value) ? value.map(line).filter(Boolean) : [];
var visible = (text) => text.replace(/\r\n?|[\u2028\u2029\u0085\v\f]/g, `
`).replace(/[\u0000-\u0008\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "");
var line = (value) => visible(words(value)).replace(/\s+/g, " ").trim();
var plain = (text) => text.replace(/([\\`*_[\]<>#|~])/g, "\\$1");
var quoted = (text) => visible(text).replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, `

`).trim().split(`
`).map((one) => one ? `> ${plain(one)}` : ">").join(`
`);
var grouped = (value) => String(Math.round(value)).replace(/\B(?=(\d{3})+$)/g, ",");
var some = (all, most) => all.length > most ? `${all.slice(0, most).join(", ")} and ${all.length - most} more` : all.join(", ");
function textOf({ kind, title, subtitle, facts: all, summary, more, address, body, picture, links }) {
  const facts = all.filter(({ value }) => value);
  const lines = [`${kind}${subtitle ? `: ${plain(subtitle)}` : ""}`, ...facts.map(({ label, value }) => `${label}: ${plain(value)}`), ...more, ...(links ?? []).map((one) => `${one.label}: ${one.address}`), address];
  return {
    title,
    text: `${[`# ${plain(title)}`, lines.filter(Boolean).map((one) => `- ${one}`).join(`
`), body].filter(Boolean).join(`

`)}
`,
    card: { title, ...subtitle && { subtitle }, facts, ...summary && { summary }, ...picture && { picture }, ...links && { links } }
  };
}
var start = (text) => line(visible(text).trim().split(/\n\s*\n|\n/)[0]);

// src/book.ts
function bookOf({ hostname, pathname }) {
  if (/^(www\.)?openlibrary\.org$/.test(hostname)) {
    const [, work, edition, isbn] = /^\/(?:works\/(OL\d+W)|books\/(OL\d+M)|isbn\/([\dXx-]{10,17}))(?:\/[^/]*)?\/?$/.exec(pathname) ?? [];
    const question = work ? `key:"/works/${work}"` : edition ? `edition_key:${edition}` : isbn ? `isbn:${isbn.replaceAll("-", "")}` : undefined;
    return question ? { address: "", at: "openlibrary", questions: [question], name: "" } : undefined;
  }
  if (!/^(www\.)?goodreads\.com$/.test(hostname))
    return;
  const [, id, slug = ""] = /^\/(?:[a-z]{2}\/)?book\/show\/(\d{1,12})(?:[.-]([^/]*))?\/?$/.exec(pathname) ?? [];
  if (!id)
    return;
  let name = "";
  try {
    name = decodeURIComponent(slug).replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 150);
  } catch {}
  return { address: `https://www.goodreads.com/book/show/${id}`, at: "goodreads", questions: [`id_goodreads:${id}`, ...name ? [`title:(${name.toLowerCase()})`] : []], name };
}
var scansOf = (raw, title) => {
  const start2 = tight(title.replace(/^(the|an?) /i, "")).slice(0, 12);
  return (Array.isArray(raw) ? raw : []).filter((one) => typeof one === "string" && /^[\w.-]{3,100}$/.test(one)).sort((a, b) => Number(b.startsWith(start2)) - Number(a.startsWith(start2)));
};
var readBooks = (raw) => list(object(raw).docs).flatMap((one) => {
  const [, work] = /^\/works\/(OL\d+W)$/.exec(words(one.key)) ?? [];
  const title = line(one.title);
  return work && title ? [{ work, title, subtitle: line(one.subtitle), by: names(one.author_name), year: count(one.first_publish_year), pages: count(one.number_of_pages_median), rating: count(one.ratings_average), votes: count(one.ratings_count), cover: count(one.cover_i), scans: scansOf(one.ia, title) }] : [];
});
var simple = (text) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
var tight = (text) => simple(text).replaceAll(" ", "");
var sameTitle = (books, name) => books.filter(({ title, subtitle }) => [title, `${title} ${subtitle}`].some((one) => tight(one) === tight(name))).sort((a, b) => b.votes - a.votes)[0];
function readAbout(raw) {
  const { description, covers } = object(raw);
  const all = words(description) || words(object(description).value);
  return { about: all.split(/\n\s*-{3,}/)[0].trim().slice(0, 20000), covers: Array.isArray(covers) ? covers.map(count).filter(Boolean) : [] };
}
function bookText(book, { about, picture, byTitle, link }) {
  const { title, subtitle, by, year, pages, rating, votes, work } = book;
  const facts = [
    { label: "First published", value: year ? String(year) : "" },
    { label: "Pages", value: pages ? `about ${pages}` : "" },
    { label: "Rating at Open Library", value: rating && votes ? `${rating.toFixed(1)} of 5, ${grouped(votes)} ${votes === 1 ? "vote" : "votes"}` : "" },
    { label: "Found by", value: byTitle ? "the title in the link. May be another book" : "" }
  ];
  const page = `https://openlibrary.org/works/${work}`;
  return textOf({
    kind: "Book",
    title: subtitle ? `${title}: ${subtitle}` : title,
    subtitle: some(by, 3),
    facts,
    summary: start(about),
    more: link.at === "goodreads" ? ["Goodreads was not read. All of this is from Open Library."] : ["From Open Library."],
    address: link.address || page,
    body: about ? `## What it is about

${quoted(about)}` : "",
    ...picture && { picture },
    ...link.at === "goodreads" && { links: [{ label: "Open Library", address: page }] }
  });
}
var unknownBook = ({ name, address }) => ({
  title: name || "A book on Goodreads",
  text: `# ${name || "A book on Goodreads"}

A book on Goodreads. The name is only from the address.
Open Library does not know it, and Goodreads does not allow programs to read its pages.
${address}
`
});

// src/page.ts
var MOST = 120;
var cut = (text) => text.length > MOST ? `${text.slice(0, MOST).replace(/[\s,.;:\u2013\u2014-]+\S*$/, "")}\u2026` : text;
var SIGNS = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", "#039": "'", "#x27": "'" };
var clean = (value) => line(words(value).slice(0, 5000).replace(/<\/?[a-z][^<>]*>/gi, " ").replace(/&(\w+|#\w+);/g, (all, name) => Object.hasOwn(SIGNS, name.toLowerCase()) ? SIGNS[name.toLowerCase()] : all));
var ABOUT = /(Article|Posting|Product|Page|Recipe|Event|Course|Book|Movie|Series|Video|VideoObject|Application|Dataset|Place|Restaurant)$/;
function aboutOf(data) {
  const all = (Array.isArray(data) ? data : []).flatMap((block) => Array.isArray(block) ? block : [block, ...list(object(block)["@graph"])]).filter(isObject);
  return all.find((one) => [one["@type"]].flat().some((type) => ABOUT.test(words(type)))) ?? {};
}
var pictureIn = (value) => {
  const [one] = [value].flat();
  return words(one) || words(object(one).url) || words(object(one).contentUrl);
};
function previewOf(raw, want) {
  const { title: name, meta: named, data } = object(raw);
  const [meta, about] = [object(named), aboutOf(data)];
  const first = (...all) => all.map(clean).find(Boolean) ?? "";
  const title = first(meta["og:title"], meta["twitter:title"], about.headline, about.name, name);
  const says = first(meta["og:description"], meta["twitter:description"], meta.description, about.description);
  const description = cut(says === title ? "" : title.length >= 20 && says.startsWith(`${title} `) ? says.slice(title.length).trim() : says);
  const picture = [meta["og:image:secure_url"], meta["og:image"], meta["og:image:url"], meta["twitter:image"], meta["twitter:image:src"], pictureIn(about.image)].map(words).find(Boolean);
  if (!title || !description && !picture)
    return;
  return { title, text: "", card: { title, facts: [], ...description && { subtitle: description }, ...picture && { picture: { want, values: { address: picture } } } } };
}

// src/paper.ts
function paperOf({ hostname, pathname }) {
  if (/^(www\.|export\.)?arxiv\.org$/.test(hostname)) {
    const [, id] = /^\/abs\/(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?\/?$/.exec(pathname) ?? [];
    return id ? { doi: `10.48550/arXiv.${id}`, arxiv: id } : undefined;
  }
  if (!/^((www|dx)\.)?doi\.org$/.test(hostname))
    return;
  try {
    const [, doi] = /^\/(10\.\d{4,9}\/\S{1,300})$/.exec(decodeURIComponent(pathname)) ?? [];
    const [, arxiv] = /^10\.48550\/arxiv\.(.+)$/i.exec(doi ?? "") ?? [];
    return doi ? { doi, ...arxiv && { arxiv } } : undefined;
  } catch {
    return;
  }
}
var bare = (value) => words(value).replace(/<\/(?:jats:)?(?:p|title|sec)>/g, `
`).replace(/<\/?[a-zA-Z][^<>]{0,300}>/g, "").replace(/&(lt|gt|amp|quot|apos);/g, (_, name) => ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" })[name]);
var human = (kind) => kind.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("-", " ").toLowerCase();
var dayOf = (value) => {
  const [parts] = Array.isArray(object(value)["date-parts"]) ? object(value)["date-parts"] : [];
  return Array.isArray(parts) && parts.every((one) => count(one)) ? parts.slice(0, 3).map((one, at) => String(one).padStart(at ? 2 : 4, "0")).join("-") : "";
};
var NOTICES = { retraction: "Retracted", withdrawal: "Withdrawn", removal: "Removed", expression_of_concern: "Expression of concern", partial_retraction: "Partly retracted" };
function readCrossref(raw) {
  const one = object(object(raw).message);
  const title = line(bare(names(one.title)[0]));
  if (!title)
    return;
  return {
    title,
    by: list(one.author).map(({ given, family, name }) => line(name) || [line(given), line(family)].filter(Boolean).join(" ")).filter(Boolean),
    date: dayOf(one.published),
    where: line(bare(names(one["container-title"])[0])) || line(one.publisher),
    kind: human(line(one.type)),
    cited: count(one["is-referenced-by-count"]),
    notice: [...new Set(list(one["updated-by"]).flatMap(({ type }) => NOTICES[words(type)] ?? []))].join(", "),
    subjects: [],
    about: bare(one.abstract).trim().replace(/^Abstract\s*\n\s*/i, "")
  };
}
function readDataCite(raw) {
  const one = object(object(object(raw).data).attributes);
  const title = line(bare(object(list(one.titles)[0]).title));
  if (!title)
    return;
  const dates = list(one.dates);
  const dated = (kind) => dates.filter(({ dateType }) => dateType === kind).map(({ date }) => /^\d{4}-\d{2}-\d{2}/.exec(words(date))?.[0] ?? "").filter(Boolean).sort()[0];
  const subjects = list(one.subjects);
  return {
    title,
    by: list(one.creators).map(({ givenName, familyName, name }) => line(familyName) ? [line(givenName), line(familyName)].filter(Boolean).join(" ") : line(name)).filter(Boolean),
    date: dated("Submitted") ?? dated("Issued") ?? (count(one.publicationYear) ? String(one.publicationYear) : ""),
    where: line(words(one.publisher) || object(one.publisher).name),
    kind: human(line(object(one.types).resourceTypeGeneral)),
    cited: 0,
    notice: "",
    subjects: subjects.filter(({ subjectScheme }) => subjectScheme === "arXiv").map(({ subject }) => line(subject)),
    about: bare(list(one.descriptions).find(({ descriptionType }) => descriptionType === "Abstract")?.description).trim()
  };
}
function paperText({ title, by, date, where, kind, cited, notice, subjects, about }, { doi, arxiv }, from) {
  const facts = [
    { label: "Notice", value: notice },
    { label: "Published", value: date },
    { label: "In", value: where },
    { label: "Kind", value: kind },
    { label: "Cited by", value: cited ? `${grouped(cited)}, counted by Crossref` : "" }
  ];
  const address = arxiv ? `https://arxiv.org/abs/${arxiv}` : `https://doi.org/${encodeURIComponent(doi).replaceAll("%2F", "/")}`;
  return textOf({
    kind: "Paper",
    title,
    subtitle: some(by, 4),
    facts,
    summary: about ? line(about) : "",
    more: [by.length > 4 && `All authors: ${plain(some(by, 60))}`, subjects.length && `Subjects: ${plain(some(subjects, 8))}`, `From ${from}. The paper itself is not here${about ? "" : ", and there is no abstract"}.`].filter((one) => typeof one === "string"),
    address,
    body: about ? `## Abstract

${quoted(about)}` : "",
    ...arxiv && { links: [{ label: "PDF", address: `https://arxiv.org/pdf/${arxiv}` }] }
  });
}

// src/wikipedia.ts
var LANGUAGES = { en: "english", fi: "finnish" };
function articleOf({ hostname, pathname }) {
  const [, language] = /^(en|fi)\.(?:m\.)?wikipedia\.org$/.exec(hostname) ?? [];
  const [, name] = /^\/wiki\/([^/].*)$/.exec(pathname) ?? [];
  if (!language || !name)
    return;
  try {
    const title = decodeURIComponent(name).replaceAll("_", " ").trim();
    return title && !title.includes("|") ? { from: LANGUAGES[language], title } : undefined;
  } catch {
    return;
  }
}
function photoOf(source) {
  const url = URL.parse(words(source));
  if (!url || !/^(thumb|upload)\.wikimedia\.org$/.test(url.hostname))
    return;
  const [, project, a, ab, file, size] = /^\/wikipedia\/([a-z]+)\/thumb\/(\w)\/(\w\w)\/([^/]+)\/([^/]+)$/.exec(url.pathname) ?? [];
  if (!project || !a || !ab || !file || !size)
    return;
  try {
    return { project, a, ab, file: decodeURIComponent(file), size: decodeURIComponent(size) };
  } catch {
    return;
  }
}
function bodyOf(extract) {
  const parts = [{ heading: "", level: 0, text: "" }];
  for (const one of visible(extract).split(`
`)) {
    const [, marks, heading] = /^(={2,6}) (.+) \1$/.exec(one) ?? [];
    if (marks && heading)
      parts.push({ heading, level: marks.length, text: "" });
    else
      parts.at(-1).text += `${plain(one)}
`;
  }
  const full = (at) => {
    if (parts[at].text.trim())
      return true;
    for (let next = at + 1;next < parts.length && parts[next].level > parts[at].level; next++)
      if (parts[next].text.trim())
        return true;
    return false;
  };
  return parts.flatMap(({ heading, level, text }, at) => full(at) ? [...heading ? [`${"#".repeat(level)} ${plain(heading.trim())}`] : [], text.trim().replace(/\n+/g, `

`)] : []).filter(Boolean).join(`

`);
}
function readArticle(raw, { from }, photo) {
  const [page] = list(object(object(raw).query).pages);
  if (!page)
    throw new Error("Wikipedia sent something else than expected.");
  if (page.missing === true)
    throw new Error("Wikipedia has no article with this name.");
  const [title, extract] = [line(page.title), words(page.extract)];
  if (page.ns !== 0 || !title || !extract.trim())
    return;
  const values = photo && isObject(page.thumbnail) ? photoOf(page.thumbnail.source) : undefined;
  return textOf({
    kind: `Article in the ${from === "english" ? "English" : "Finnish"} Wikipedia`,
    title,
    subtitle: line(page.description),
    facts: [],
    summary: start(extract),
    more: ["Text from Wikipedia, licence CC BY-SA 4.0. Tables, notes and lists of sources are not here."],
    address: `https://${from === "english" ? "en" : "fi"}.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
    body: bodyOf(extract),
    ...values && { picture: { want: "photo", values } }
  });
}

// src/read.ts
var get = async ({ ask }, what, values) => {
  const answer = await ask(what, values);
  if (!("json" in answer))
    throw new Error("The answer was of another kind than expected.");
  return answer.json;
};
var says = (error) => error instanceof Error ? error.message : "";
async function wikipedia(link, article) {
  if (!link.may.includes(article.from))
    return;
  return readArticle(await get(link, article.from, { title: article.title }), article, link.may.includes("photo"));
}
async function pictureOf(link, covers, scans) {
  const all = [
    ...[...new Set(covers)].slice(0, 3).map((cover) => ({ want: "cover", values: { cover: String(cover) } })),
    ...scans.slice(0, 2).map((scan) => ({ want: "scan", values: { scan } }))
  ];
  for (const { want, values } of all.filter(({ want: want2 }) => link.may.includes(want2))) {
    const works = await link.ask(want, values).then((got) => ("mime" in got), () => false);
    if (works)
      return { want, values };
  }
  return;
}
async function book(link, wanted) {
  if (!link.may.includes("book"))
    return;
  for (const [at, question] of wanted.questions.entries()) {
    const books = readBooks(await get(link, "book", { question }));
    const found = at ? sameTitle(books, wanted.name) : books[0];
    if (!found)
      continue;
    const { about, covers } = link.may.includes("about") ? await get(link, "about", { work: found.work }).then(readAbout, () => readAbout(undefined)) : readAbout(undefined);
    return bookText(found, { about, picture: await pictureOf(link, [found.cover, ...covers].filter(Boolean), found.scans), byTitle: at > 0, link: wanted });
  }
  if (wanted.at === "goodreads")
    return unknownBook(wanted);
  throw new Error("Open Library does not know this book.");
}
async function paper(link, wanted) {
  const { doi, arxiv } = wanted;
  const { may } = link;
  let missing = false;
  if (!arxiv && may.includes("article")) {
    try {
      const found = readCrossref(await get(link, "article", { doi }));
      if (!found)
        throw new Error("Crossref sent something else than expected.");
      return paperText(found, wanted, "Crossref");
    } catch (error) {
      if (!/\(404\)/.test(says(error)))
        throw error;
      missing = true;
    }
  }
  if (!may.includes("preprint")) {
    if (missing)
      throw new Error("Crossref does not know this paper. DataCite may, when it is allowed in Settings.");
    return;
  }
  try {
    const found = readDataCite(await get(link, "preprint", { doi }));
    if (!found)
      throw new Error("DataCite sent something else than expected.");
    return paperText(found, wanted, "DataCite");
  } catch (error) {
    if (/\(404\)/.test(says(error)))
      throw new Error(missing ? "Neither Crossref nor DataCite knows this paper." : "DataCite does not know this paper.");
    throw error;
  }
}
async function page(link) {
  if (!link.types?.includes("page") || !link.may.includes("page"))
    return;
  return get(link, "page", {}).then((data) => previewOf(data, "page"), () => {
    return;
  });
}
async function known(link) {
  const { types = [] } = link;
  const url = new URL(link.address);
  const article = types.includes("wikipedia") && articleOf(url);
  if (article)
    return wikipedia(link, article);
  const wanted = types.includes("book") && bookOf(url);
  if (wanted)
    return book(link, wanted);
  const one = types.includes("paper") && paperOf(url);
  return one ? paper(link, one) : undefined;
}
var read = async (link) => await known(link) ?? page(link);
var read_default = read;
export {
  read_default as default
};
