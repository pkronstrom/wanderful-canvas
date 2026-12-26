import type { PDFDocumentProxy } from "unpdf/pdfjs";
import type { Rect } from "../pdf-notes.ts";
import type * as Lib from "./pdf-lib.ts";

/** A piece of text on a page, as pdf.js gives it. */
export type Piece = { str: string; transform: number[]; width: number; fontName: string; hasEOL: boolean };
type Style = { ascent?: number; descent?: number; vertical?: boolean; fontFamily?: string };
type Six = readonly number[];
const times = (a: Six, b: Six) => [a[0]! * b[0]! + a[2]! * b[1]!, a[1]! * b[0]! + a[3]! * b[1]!, a[0]! * b[2]! + a[2]! * b[3]!, a[1]! * b[2]! + a[3]! * b[3]!, a[0]! * b[4]! + a[2]! * b[5]! + a[4]!, a[1]! * b[4]! + a[3]! * b[5]! + a[5]!];

/** Where a piece of text is on a page, from the upper left corner. `page`: how the page itself lies. */
export function placeOf(piece: Piece, page: Six, style: Style = {}): { left: number; top: number; size: number; turn: number } {
  const [a, b, c, d, x, y] = times(page, piece.transform) as [number, number, number, number, number, number];
  const turn = Math.atan2(b, a) + (style.vertical ? Math.PI / 2 : 0);
  const size = Math.hypot(c, d);
  const up = size * (style.ascent || (style.descent ? 1 + style.descent : 0.8));
  return { left: x + up * Math.sin(turn), top: y - up * Math.cos(turn), size, turn };
}

/** The text of a page in one piece, and where each piece starts in it. */
export function joined(pieces: readonly Piece[]): { text: string; starts: number[] } {
  let text = "";
  const starts = pieces.map((one) => { const at = text.length; text += one.str + (one.hasEOL ? "\n" : ""); return at; });
  return { text, starts };
}

/** Every place with these words, in any letters and also where a line ends between them. */
export function wordsIn(text: string, words: string): { from: number; to: number }[] {
  if (!words.trim()) return [];
  const pattern = new RegExp(words.trim().split(/\s+/).map((one) => one.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("\\s+"), "giu");
  return [...text.matchAll(pattern)].map((one) => ({ from: one.index, to: one.index + one[0].length }));
}

/** Of several places with the same words, the one that is nearest to where they were. */
export const nearest = (places: { from: number; to: number }[], from: number) => places.toSorted((a, b) => Math.abs(a.from - from) - Math.abs(b.from - from))[0];

export type PageText = { pieces: Piece[]; styles: Record<string, object>; text: string; starts: number[] };
/** Where the words of a page from one place to another are, one box for a line. `wide`: how wide some words are, in any measure. */
export function rectsOf({ pieces, styles, starts }: PageText, page: Six, from: number, to: number, wide: (words: string, style: Style) => number = (words) => words.length): Rect[] {
  const lines: Rect[] = [];
  pieces.forEach((piece, i) => {
    const [a, b] = [Math.max(from - starts[i]!, 0), Math.min(to - starts[i]!, piece.str.length)];
    if (a >= b) return;
    const style = (styles[piece.fontName] ?? {}) as Style;
    const { left, top, size, turn } = placeOf(piece, page, style);
    const all = wide(piece.str, style) || 1;
    const [start, end] = [a, b].map((at) => (piece.width * wide(piece.str.slice(0, at), style)) / all) as [number, number];
    const corners = [[start, 0], [end, 0], [start, size], [end, size]].map(([x, y]) => [left + x! * Math.cos(turn) - y! * Math.sin(turn), top + x! * Math.sin(turn) + y! * Math.cos(turn)] as const);
    const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
    const [x, y, right, below] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const last = lines.at(-1);
    if (last) {
      const shared = Math.min(last[1] + last[3], below) - Math.max(last[1], y);
      const apart = Math.max(x - last[0] - last[2], last[0] - right);
      if (shared > Math.min(last[3], below - y) / 2 && apart < size * 1.5) {
        const [l, t] = [Math.min(last[0], x), Math.min(last[1], y)];
        lines[lines.length - 1] = [l, t, Math.max(last[0] + last[2], right) - l, Math.max(last[1] + last[3], below) - t];
        return;
      }
    }
    lines.push([x, y, right - x, below - y]);
  });
  return lines;
}

/** Most dots that one page may take. Phones refuse larger ones, and a few pages are drawn at a time. */
const MOST = 12_000_000;
/** How finely a page is drawn that is shown at this scale. */
export const drawnAt = (w: number, h: number, scale: number, dense: number) => Math.min(scale * dense, Math.sqrt(MOST / (w * h)));

let lib: Promise<{ lib: typeof Lib; worker: Lib.PDFWorker }> | undefined;
function library() {
  return (lib ??= (async () => {
    const address = document.querySelector<HTMLMetaElement>('meta[name="pdf"]')!.content;
    const lib = (await import(address)) as typeof Lib;
    return { lib, worker: new lib.PDFWorker({ port: new Worker(address, { type: "module" }) as unknown as null }) };
  })().catch((error) => { lib = undefined; throw error; }));
}
/** Opens a PDF. `close` has to be called when it is not needed any more. */
export async function openPdf(data: ArrayBuffer): Promise<{ doc: PDFDocumentProxy; close: () => void }> {
  const { lib, worker } = await library();
  // The rules of this page do not let WebAssembly run.
  const task = lib.getDocument({ data, worker, useWasm: false, useSystemFonts: true, verbosity: 0 });
  try {
    return { doc: await task.promise, close: () => void task.destroy() };
  } catch (error) {
    void task.destroy();
    throw new Error((error as Error).name === "PasswordException" ? "This PDF needs a password." : "This PDF could not be shown.");
  }
}
