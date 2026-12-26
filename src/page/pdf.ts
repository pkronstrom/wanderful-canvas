import type { PDFDocumentProxy } from "unpdf/pdfjs";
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
