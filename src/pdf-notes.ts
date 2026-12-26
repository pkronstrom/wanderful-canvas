import { UserError } from "./errors.ts";
import type { Drawn, Shape } from "./shared.ts";

/** What agents mark is in this colour, which the user does not have. */
export const AGENTS = "#ff9d3b";

/** The file with the notes on a PDF has the name of the PDF and this. It stands beside it, and the PDF is never changed. */
export const BESIDE = ".notes.json";
export const isBeside = (path: string) => path.toLowerCase().endsWith(`.pdf${BESIDE}`);

/** From the upper left corner of the page as it is shown, in points: left, top, width, height. */
export type Rect = [number, number, number, number];
/** `by`: who made it, when it was not the user. `at`: when. `text`: the words of the user on it. `asked`: the conversation where it was asked about. */
type Any = { id: string; page: number; text?: string; asked?: string; by?: string; at?: string };
/** `from`: where its words start in the text of the page. `lost`: they are not in the PDF any more. */
export type Highlight = Any & { kind: "highlight"; colour: string; quote: string; from: number; rects: Rect[]; lost?: true };
/** `near`: the words beside it. */
export type Comment = Any & { kind: "comment"; x: number; y: number; near?: string };
export type Drawing = Any & { kind: "drawing" } & Pick<Drawn, "colour" | "size" | "points" | "shape" | "even">;
export type PdfNote = Highlight | Comment | Drawing;
/** `pdf`: the content of the PDF that the places are for. */
export type PdfNotes = { pdf?: string; notes: PdfNote[] };
export type NotesChange = { put?: PdfNote[]; drop?: string[]; pdf?: string };

const SHAPES: Shape[] = ["line", "arrow", "rect", "ellipse"];
const MOST = 20_000;
const MAX_BYTES = 20_000_000;
const KEYS = new Set(["id", "page", "text", "asked", "by", "at", "kind", "colour", "quote", "from", "rects", "lost", "x", "y", "near", "size", "points", "shape", "even"]);

const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) < 1e6;
const words = (value: unknown, most: number) => (typeof value === "string" && value ? value.slice(0, most) : undefined);
const tidy = (value: number) => Math.round(value * 100) / 100;
const rows = (value: unknown, long: number, most: number) => (Array.isArray(value) && value.length > 0 && value.length <= most && value.every((one) => Array.isArray(one) && one.length === long && one.every(number)) ? value.map((one: number[]) => one.map(tidy)) : undefined);

/** A note as we know it, or nothing when it is none. The file can be written by anything. */
export function noteOf(value: unknown): PdfNote | undefined {
  if (!value || typeof value !== "object") return undefined;
  const one = value as Record<string, unknown>;
  const colour = typeof one.colour === "string" && /^#[0-9a-f]{6}$/i.test(one.colour) ? one.colour : undefined;
  if (typeof one.id !== "string" || !/^[\w-]{1,64}$/.test(one.id) || !Number.isInteger(one.page) || (one.page as number) < 1) return undefined;
  const [text, asked, by, at] = [words(one.text, 20_000), words(one.asked, 64), words(one.by, 100), words(one.at, 40)];
  const any = { id: one.id, page: one.page as number, ...(text && { text }), ...(asked && { asked }), ...(by && { by }), ...(at && { at }) };
  if (one.kind === "comment" && number(one.x) && number(one.y)) {
    const near = words(one.near, 300);
    return { ...any, kind: "comment", x: tidy(one.x), y: tidy(one.y), ...(near && { near }) };
  }
  if (one.kind === "highlight") {
    const [quote, rects] = [words(one.quote, 20_000), rows(one.rects, 4, 2000) as Rect[] | undefined];
    if (!quote || !rects || !colour || !number(one.from)) return undefined;
    return { ...any, kind: "highlight", colour, quote, from: one.from, rects, ...(one.lost === true && { lost: true as const }) };
  }
  if (one.kind === "drawing") {
    const points = rows(one.points, 3, 10_000) as Drawn["points"] | undefined;
    const shape = SHAPES.find((shape) => shape === one.shape);
    if (!points || !colour || !number(one.size) || one.size <= 0 || (shape && points.length !== 2)) return undefined;
    return { ...any, kind: "drawing", colour, size: one.size, points, ...(shape ? { shape } : { even: one.even === true }) };
  }
  return undefined;
}

type Raw = { [key: string]: unknown; notes: unknown[] };
function rawOf(text: string): Raw {
  let value: unknown;
  try { value = JSON.parse(text); } catch {}
  if (!value || typeof value !== "object" || !Array.isArray((value as Raw).notes)) throw new UserError("The file with the notes on this PDF cannot be read, so nothing in it was changed.");
  return value as Raw;
}
export function readNotes(text: string): PdfNotes {
  const { pdf, notes } = rawOf(text);
  return { ...(typeof pdf === "string" && { pdf }), notes: notes.flatMap((one) => noteOf(one) ?? []) };
}

/** What a change makes of the notes. The same on the page, before it is saved, and in the file. */
export function changed(notes: readonly PdfNote[], { put = [], drop = [] }: NotesChange): PdfNote[] {
  const next = new Map(notes.map((one) => [one.id, one]));
  for (const id of drop) next.delete(id);
  for (const one of put) next.set(one.id, one);
  return [...next.values()];
}

/** Two changes as one. The later one wins. */
export function both(first: NotesChange | undefined, then: NotesChange): NotesChange {
  const [put, drop] = [then.put ?? [], then.drop ?? []];
  const news = new Set([...put.map((one) => one.id), ...drop]);
  return { put: [...(first?.put ?? []).filter((one) => !news.has(one.id)), ...put], drop: [...(first?.drop ?? []).filter((id) => !news.has(id)), ...drop], pdf: then.pdf ?? first?.pdf };
}

/** The file after a change. What is in it that we do not know stays. One note a line, so that Git shows what changed. */
export function writeNotes(before: string | undefined, name: string, { put = [], drop = [], pdf }: NotesChange): string {
  const raw = before === undefined ? { about: `Notes on ${name}. Places are in points from the upper left corner of a page as it is shown.`, version: 1, notes: [] } as Raw : rawOf(before);
  const clean = put.map((one) => noteOf(one));
  if (clean.some((one) => !one)) throw new UserError("This note cannot be saved.");
  const gone = new Set(drop);
  const news = new Map(clean.map((one) => [one!.id, one!]));
  const idOf = (one: unknown) => (one as { id?: string } | null)?.id ?? "";
  const kept = raw.notes.filter((one) => !gone.has(idOf(one)) || news.has(idOf(one))).map((one) => {
    const next = news.get(idOf(one));
    if (!next) return one;
    news.delete(next.id);
    return { ...Object.fromEntries(Object.entries(one as object).filter(([key]) => !KEYS.has(key))), ...next };
  });
  const notes = [...kept, ...news.values()];
  if (notes.length > MOST) throw new UserError(`A PDF can have ${MOST} notes at the most.`);
  const { notes: _, ...head } = { ...raw, ...(pdf && { pdf }) };
  const lines = [...Object.entries(head).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`), `  "notes": [${notes.length ? `\n${notes.map((one) => `    ${JSON.stringify(one)}`).join(",\n")}\n  ` : ""}]`];
  const text = `{\n${lines.join("\n")}\n}\n`;
  if (text.length > MAX_BYTES) throw new UserError("There is no more room for notes on this PDF.");
  return text;
}

/** How agents name a note. */
export const noteId = (id: string) => (id.length > 20 ? id.slice(0, 8) : id);
const flat = (text: string) => text.replace(/\s+/g, " ").trim();
function told(note: PdfNote): string {
  const said = note.text ? `: ${flat(note.text)}` : "";
  if (note.kind === "highlight") return `highlighted “${flat(note.quote)}”${said}`;
  if (note.kind === "comment") return `commented${note.near ? ` beside “${flat(note.near)}”` : ""}${said}`;
  return `drew ${note.shape ? { line: "a line", arrow: "an arrow", rect: "a rectangle", ellipse: "an ellipse" }[note.shape] : "by hand"}`;
}
const listed = (notes: PdfNote[]) => notes.map((one) => `- ${noteId(one.id)}, ${one.by ? `the agent ${flat(one.by)}` : "the user"} ${told(one)}`).join("\n");
/** The text of a PDF as agents read it: after the words of each page, what is marked and written there. `text`: with a heading for each page, as `readPdf` makes it. */
export function withNotes(text: string | undefined, notes: readonly PdfNote[]): string | undefined {
  if (!notes.length) return text;
  const lost = notes.filter((one) => one.kind === "highlight" && one.lost);
  const pages = Map.groupBy(notes.filter((one) => !lost.includes(one)), (one) => one.page);
  const on = (page: number) => { const all = pages.get(page); pages.delete(page); return all ? `[Notes on page ${page}]\n${listed(all)}\n\n` : ""; };
  // In the words of the PDF itself, # and [ have a \ before them, so nothing there can look like this.
  const parts = (text ?? "(No text of this PDF can be read here. These are only the notes on it.)\n").split(/^(?=## Page \d+$)/m);
  const read = parts.map((part) => { const page = /^## Page (\d+)$/m.exec(part)?.[1]; const added = page && on(Number(page)); return added ? `${part.trimEnd()}\n\n${added}` : part; }).join("");
  const rest = [...pages.keys()].sort((a, b) => a - b).map((page) => `## Page ${page}\n\n${on(page)}`).join("");
  return `${read.trimEnd()}\n${rest && `\n${rest.trimEnd()}\n`}${lost.length ? `\n[Notes on words that are not in the PDF any more]\n${listed(lost)}\n` : ""}`;
}
