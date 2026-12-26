import type { PDFDocumentProxy } from "unpdf/pdfjs";
import type { PdfNote } from "../pdf-notes.ts";
import { straight } from "./strokes.ts";

type Point = readonly [number, number];
/** As pdf.js writes them into a file: a highlight or a line, and the words on it. */
const [INK, HIGHLIGHT] = [15, 9];
const NONE = [NaN, NaN, NaN, NaN];

/** `to`: from a place on the page as it is shown to one in the PDF. */
function annotationOf(note: PdfNote, to: (x: number, y: number) => Point): Record<string, unknown> | undefined {
  if (note.kind === "highlight" && note.lost) return undefined;
  const hex = note.kind === "comment" ? "#1f6fd6" : note.colour;
  const color = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const around = (points: readonly Point[], more = 0) => {
    const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
    return [Math.min(...xs) - more, Math.min(...ys) - more, Math.max(...xs) + more, Math.max(...ys) + more];
  };
  const common = { pageIndex: note.page - 1, color, rotation: 0, date: note.at ? new Date(note.at) : new Date(), user: note.by };
  if (note.kind === "drawing") {
    const lines = (note.shape ? straight(note) : [note.points]).map((line) => line.map(([x, y]) => to(x!, y!)));
    // A dot is a line that ends where it starts.
    for (const line of lines) if (line.length === 1) line.push(line[0]!);
    return {
      ...common, annotationType: INK, opacity: 1, // A pen line is drawn thinner than its size, unless it is pressed hard.
      thickness: note.shape ? note.size : note.size * 0.6, rect: around(lines.flat(), note.size),
      paths: { lines: lines.map((line) => line.flatMap((point) => [...NONE, ...point])), points: lines.map((line) => line.flat()) },
    };
  }
  // A comment on a spot is a small square there, because other programs open the words on that.
  const boxes = note.kind === "highlight" ? note.rects : [[note.x, note.y - 12, 12, 12] as const];
  const corners = boxes.map(([x, y, w, h]) => [to(x, y), to(x + w, y), to(x, y + h), to(x + w, y + h)] as const);
  const rect = around(corners.flat());
  return {
    ...common, annotationType: HIGHLIGHT, opacity: note.kind === "highlight" ? 0.45 : 0.8, rect,
    quadPoints: corners.flat(2), outlines: corners.map(([a, b, c, d]) => [...a, ...b, ...d, ...c]),
    ...(note.text && { popup: { contents: note.text, rect: [rect[2], rect[1]! - 100, rect[2]! + 180, rect[1]] } }),
  };
}

/** The PDF with the notes in it, as other programs know them: they can be read, moved and taken out there. `doc` is used up. */
export async function baked(doc: PDFDocumentProxy, notes: readonly PdfNote[]): Promise<Uint8Array> {
  for (const [at, note] of notes.entries()) {
    if (note.page > doc.numPages) continue;
    const view = (await doc.getPage(note.page)).getViewport({ scale: 1 });
    const made = annotationOf(note, (x, y) => view.convertToPdfPoint(x, y) as [number, number]);
    if (made) doc.annotationStorage.setValue(`pdfjs_internal_editor_${at}`, made);
  }
  return doc.saveDocument();
}
