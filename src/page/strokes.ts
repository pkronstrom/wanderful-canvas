import { getStroke } from "perfect-freehand";

/** One line of a sketch. `points`: x, y and how hard the pen was pressed. `even`: drawn without a pen, so the pressure is made up. */
export type Stroke = { id: string; colour: string; size: number; points: [number, number, number][]; even?: boolean };

export const PAPER = { w: 1200, h: 900 };
export const COLOURS = ["#1c1c1e", "#d3302f", "#1f6fd6", "#1d8a4b"];
export const SIZES = [5, 14];
const round = (value: number) => Math.round(value * 10) / 10;

/** The outline of a stroke as a path. */
export function outline(stroke: Stroke, done = true): string {
  const at = getStroke(stroke.points, { size: stroke.size, thinning: 0.55, smoothing: 0.5, streamline: 0.4, simulatePressure: !!stroke.even, last: done });
  if (!at.length) return "";
  let path = `M${round(at[0]![0]!)} ${round(at[0]![1]!)}Q`;
  at.forEach(([x, y], i) => {
    const [nx, ny] = at[(i + 1) % at.length]!;
    path += `${round(x!)} ${round(y!)} ${round((x! + nx!) / 2)} ${round((y! + ny!) / 2)} `;
  });
  return `${path.trimEnd()}Z`;
}

/** A sketch as a picture that any program can show. The strokes themselves go along, so it can be drawn on again. */
export const toSvg = (strokes: readonly Stroke[]): string =>
  [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAPER.w} ${PAPER.h}" width="${PAPER.w}" height="${PAPER.h}">`,
    `<rect width="${PAPER.w}" height="${PAPER.h}" fill="#fff"/>`,
    ...strokes.map((one) => `<path fill="${one.colour}" d="${outline(one)}" data-stroke="${one.id} ${one.size} ${one.even ? 1 : 0} ${one.points.map(([x, y, p]) => `${round(x)},${round(y)},${Math.round(p * 100) / 100}`).join(" ")}"/>`),
    "</svg>\n",
  ].join("\n");

/** The strokes in a sketch. The file may have been changed by anything, so only what looks right is taken. */
export function readSvg(text: string): Stroke[] {
  const found: Stroke[] = [];
  for (const [tag] of text.matchAll(/<path\b[^>]*>/g)) {
    const colour = /\sfill="(#[0-9a-f]{3,8})"/i.exec(tag)?.[1];
    const [id, size, even, ...points] = /\sdata-stroke="([^"]*)"/.exec(tag)?.[1]?.split(" ") ?? [];
    const read = points.map((one) => one.split(",").map(Number)).filter((one): one is [number, number, number] => one.length === 3 && one.every(Number.isFinite));
    if (id && colour && Number(size) > 0 && read.length) found.push({ id, colour, size: Number(size), points: read, even: even === "1" });
  }
  return found;
}

/** What is on the page now, after the file changed elsewhere: theirs, with what was drawn and erased here since `before`. */
export function join(before: readonly Stroke[], mine: readonly Stroke[], theirs: readonly Stroke[]): Stroke[] {
  const [had, have, got] = [before, mine, theirs].map((list) => new Set(list.map((one) => one.id))) as [Set<string>, Set<string>, Set<string>];
  return [...theirs.filter((one) => have.has(one.id) || !had.has(one.id)), ...mine.filter((one) => !had.has(one.id) && !got.has(one.id))];
}

/** Whether the eraser at this place touches a stroke. */
export function hits(stroke: Stroke, x: number, y: number, reach: number): boolean {
  const near = reach + stroke.size / 2;
  return stroke.points.some(([bx, by], i) => {
    const [ax, ay] = stroke.points[Math.max(0, i - 1)]!;
    const long = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = long ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long)) : 0;
    return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) <= near;
  });
}
