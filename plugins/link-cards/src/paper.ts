// Scientific papers, from the two registers where most of them have their number: Crossref and DataCite. Every paper on arXiv is in DataCite.
import { count, type Fact, grouped, line, list, names, object, plain, quoted, some, textOf, words } from "./words.ts";

export type PaperLink = { doi: string; arxiv?: string };

export function paperOf({ hostname, pathname }: URL): PaperLink | undefined {
  // Only the page about a paper. A link to the paper itself, as a PDF or a page, gives more when it is read as an ordinary link.
  if (/^(www\.|export\.)?arxiv\.org$/.test(hostname)) {
    const [, id] = /^\/abs\/(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?\/?$/.exec(pathname) ?? [];
    return id ? { doi: `10.48550/arXiv.${id}`, arxiv: id } : undefined;
  }
  if (!/^((www|dx)\.)?doi\.org$/.test(hostname)) return undefined;
  try {
    const [, doi] = /^\/(10\.\d{4,9}\/\S{1,300})$/.exec(decodeURIComponent(pathname)) ?? [];
    const [, arxiv] = /^10\.48550\/arxiv\.(.+)$/i.exec(doi ?? "") ?? [];
    return doi ? { doi, ...(arxiv && { arxiv }) } : undefined;
  } catch {
    return undefined;
  }
}

export type Paper = { title: string; by: string[]; date: string; where: string; kind: string; cited: number; notice: string; subjects: string[]; about: string };
/** Titles and abstracts come with marks for italics and the like. */
const bare = (value: unknown) => words(value).replace(/<\/(?:jats:)?(?:p|title|sec)>/g, "\n").replace(/<\/?[a-zA-Z][^<>]{0,300}>/g, "").replace(/&(lt|gt|amp|quot|apos);/g, (_, name: string) => ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" })[name]!);
const human = (kind: string) => kind.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("-", " ").toLowerCase();
/** A year, or a whole day when it is known. */
const dayOf = (value: unknown) => {
  const [parts] = Array.isArray(object(value)["date-parts"]) ? (object(value)["date-parts"] as unknown[]) : [];
  return Array.isArray(parts) && parts.every((one) => count(one)) ? parts.slice(0, 3).map((one, at) => String(one).padStart(at ? 2 : 4, "0")).join("-") : "";
};
const NOTICES: Record<string, string> = { retraction: "Retracted", withdrawal: "Withdrawn", removal: "Removed", expression_of_concern: "Expression of concern", "partial_retraction": "Partly retracted" };

export function readCrossref(raw: unknown): Paper | undefined {
  const one = object(object(raw).message);
  const title = line(bare(names(one.title)[0]));
  if (!title) return undefined;
  return {
    title, by: list(one.author).map(({ given, family, name }) => line(name) || [line(given), line(family)].filter(Boolean).join(" ")).filter(Boolean),
    date: dayOf(one.published), where: line(bare(names(one["container-title"])[0])) || line(one.publisher), kind: human(line(one.type)), cited: count(one["is-referenced-by-count"]),
    notice: [...new Set(list(one["updated-by"]).flatMap(({ type }) => NOTICES[words(type)] ?? []))].join(", "), subjects: [], about: bare(one.abstract).trim().replace(/^Abstract\s*\n\s*/i, ""),
  };
}

export function readDataCite(raw: unknown): Paper | undefined {
  const one = object(object(object(raw).data).attributes);
  const title = line(bare(object(list(one.titles)[0]).title));
  if (!title) return undefined;
  const dates = list(one.dates);
  const dated = (kind: string) => dates.filter(({ dateType }) => dateType === kind).map(({ date }) => /^\d{4}-\d{2}-\d{2}/.exec(words(date))?.[0] ?? "").filter(Boolean).sort()[0];
  const subjects = list(one.subjects);
  return {
    title, by: list(one.creators).map(({ givenName, familyName, name }) => (line(familyName) ? [line(givenName), line(familyName)].filter(Boolean).join(" ") : line(name))).filter(Boolean),
    date: dated("Submitted") ?? dated("Issued") ?? (count(one.publicationYear) ? String(one.publicationYear) : ""), where: line(words(one.publisher) || object(one.publisher).name),
    kind: human(line(object(one.types).resourceTypeGeneral)), cited: 0, notice: "",
    subjects: subjects.filter(({ subjectScheme }) => subjectScheme === "arXiv").map(({ subject }) => line(subject)),
    about: bare(list(one.descriptions).find(({ descriptionType }) => descriptionType === "Abstract")?.description).trim(),
  };
}

export function paperText({ title, by, date, where, kind, cited, notice, subjects, about }: Paper, { doi, arxiv }: PaperLink, from: "Crossref" | "DataCite") {
  const facts: Fact[] = [
    { label: "Notice", value: notice },
    { label: "Published", value: date },
    { label: "In", value: where },
    { label: "Kind", value: kind },
    { label: "Cited by", value: cited ? `${grouped(cited)}, counted by Crossref` : "" },
  ];
  // The number of a paper can hold signs that would end a link early.
  const address = arxiv ? `https://arxiv.org/abs/${arxiv}` : `https://doi.org/${encodeURIComponent(doi).replaceAll("%2F", "/")}`;
  return textOf({
    kind: "Paper", title, subtitle: some(by, 4), facts, summary: about ? line(about) : "",
    more: [by.length > 4 && `All authors: ${plain(some(by, 60))}`, subjects.length && `Subjects: ${plain(some(subjects, 8))}`, `From ${from}. The paper itself is not here${about ? "" : ", and there is no abstract"}.`].filter((one) => typeof one === "string"),
    address, body: about ? `## Abstract\n\n${quoted(about)}` : "", ...(arxiv && { links: [{ label: "PDF", address: `https://arxiv.org/pdf/${arxiv}` }] }),
  });
}
