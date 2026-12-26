import { getStroke } from "perfect-freehand";
import type { Drawn, Shape } from "../shared.ts";

/** One line or shape of a sketch. */
export type Stroke = Drawn & { id: string };
const SHAPES = new Set<string>(["line", "arrow", "rect", "ellipse"] satisfies Shape[]);

export const PAPER = { w: 1200, h: 900 };
export const COLOURS = ["#1c1c1e", "#d3302f", "#1f6fd6", "#1d8a4b"];
export const SIZES = [5, 14];
const round = (value: number) => Math.round(value * 10) / 10;

type Spot = readonly [number, number];
/** Where the far corner of a shape goes. `even`: as wide as it is high. */
export function pulled({ shape, points }: Drawn, [x, y]: Spot, even: boolean): [number, number] {
  const [ax, ay] = points[0]!;
  if (!even || (shape !== "rect" && shape !== "ellipse")) return [x, y];
  const most = Math.max(Math.abs(x - ax), Math.abs(y - ay));
  return [ax + (x < ax ? -most : most), ay + (y < ay ? -most : most)];
}
/** The straight pieces of a line, an arrow or a square, and what the eraser takes for a circle. */
function pieces({ shape, size, points }: Drawn): [Spot, Spot][] {
  const [[ax, ay], [bx, by]] = [points[0]!, points.at(-1)!];
  if (shape === "line") return [[[ax, ay], [bx, by]]];
  if (shape === "arrow") {
    const long = Math.hypot(bx - ax, by - ay);
    const [head, way] = [Math.min(long * 0.6, 10 + size * 3), Math.atan2(by - ay, bx - ax)];
    const side = (turn: number): [Spot, Spot] => [[bx, by], [bx - head * Math.cos(way + turn), by - head * Math.sin(way + turn)]];
    return [[[ax, ay], [bx, by]], side(0.5), side(-0.5)];
  }
  const corners: Spot[] = shape === "rect" ? [[ax, ay], [bx, ay], [bx, by], [ax, by]]
    : Array.from({ length: 32 }, (_, i) => [(ax + bx) / 2 + (Math.cos((i * Math.PI) / 16) * (bx - ax)) / 2, (ay + by) / 2 + (Math.sin((i * Math.PI) / 16) * (by - ay)) / 2]);
  return corners.map((one, i) => [one, corners[(i + 1) % corners.length]!]);
}
/** The lines of a shape, each from point to point. */
export const straight = (shape: Drawn): Spot[][] => pieces(shape);
/** A piece with round ends. All go round the same way, so where they cross stays filled. */
function rounded([[ax, ay], [bx, by]]: [Spot, Spot], size: number): string {
  const [r, long] = [size / 2, Math.hypot(bx - ax, by - ay) || 1];
  const [nx, ny] = [(-(by - ay) / long) * r, ((bx - ax) / long || (ax === bx && ay === by ? 1 : 0)) * r];
  const at = (x: number, y: number) => `${round(x)} ${round(y)}`;
  return `M${at(ax + nx, ay + ny)}L${at(bx + nx, by + ny)}A${r} ${r} 0 0 0 ${at(bx - nx, by - ny)}L${at(ax - nx, ay - ny)}A${r} ${r} 0 0 0 ${at(ax + nx, ay + ny)}Z`;
}
function ring({ size, points }: Drawn): string {
  const [[ax, ay], [bx, by]] = [points[0]!, points.at(-1)!];
  const [x, y, w, h] = [(ax + bx) / 2, (ay + by) / 2, Math.abs(bx - ax) / 2, Math.abs(by - ay) / 2];
  const oval = (rx: number, ry: number, way: 0 | 1) => (rx <= 0 || ry <= 0 ? "" : `M${round(x - rx)} ${round(y)}A${round(rx)} ${round(ry)} 0 1 ${way} ${round(x + rx)} ${round(y)}A${round(rx)} ${round(ry)} 0 1 ${way} ${round(x - rx)} ${round(y)}Z`);
  return oval(w + size / 2, h + size / 2, 1) + oval(w - size / 2, h - size / 2, 0);
}

/** Without points on nearly the same spot, which say nothing. Many small steps still make a line, and it ends where it ended. */
export function thinned(points: Drawn["points"], most = 4000): Drawn["points"] {
  const kept = [points[0]!];
  for (const one of points) if (Math.hypot(one[0] - kept.at(-1)![0], one[1] - kept.at(-1)![1]) >= 0.3) kept.push(one);
  return kept.slice(0, most);
}

/** The outline of a stroke or shape as a path that is filled. */
export function outline(stroke: Drawn, done = true): string {
  if (stroke.shape === "ellipse") return ring(stroke);
  if (stroke.shape) return pieces(stroke).map((one) => rounded(one, stroke.size)).join("");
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
    ...strokes.map((one) => `<path fill="${one.colour}" d="${outline(one)}" data-stroke="${one.id} ${one.size} ${one.shape ?? (one.even ? 1 : 0)} ${one.points.map(([x, y, p]) => `${round(x)},${round(y)},${Math.round(p * 100) / 100}`).join(" ")}"/>`),
    "</svg>\n",
  ].join("\n");

/** The strokes in a sketch. The file may have been changed by anything, so only what looks right is taken. */
export function readSvg(text: string): Stroke[] {
  const found: Stroke[] = [];
  for (const [tag] of text.matchAll(/<path\b[^>]*>/g)) {
    const colour = /\sfill="(#[0-9a-f]{3,8})"/i.exec(tag)?.[1];
    const [id, size, even, ...points] = /\sdata-stroke="([^"]*)"/.exec(tag)?.[1]?.split(" ") ?? [];
    const read = points.map((one) => one.split(",").map(Number)).filter((one): one is [number, number, number] => one.length === 3 && one.every(Number.isFinite));
    if (!id || !colour || !(Number(size) > 0) || !read.length) continue;
    const shape = even && SHAPES.has(even) && read.length === 2 ? { shape: even as Shape } : { even: even === "1" };
    found.push({ id, colour, size: Number(size), points: read, ...shape });
  }
  return found;
}

/** Whether a file holds only what is drawn here. In another one, the next line would take away what a different program put there. */
export function isOurs(text: string): boolean {
  let paths = 0;
  const rest = text.replace(/<path fill="[^"]*" d="[^"]*" data-stroke="[^"]*"\/>/g, () => (paths++, ""));
  return rest.replace(/\s+/g, "") === toSvg([]).replace(/\s+/g, "") && readSvg(text).length === paths;
}

/** What is on the page now, after the file changed elsewhere: theirs, with what was drawn and erased here since `before`. */
export function join(before: readonly Stroke[], mine: readonly Stroke[], theirs: readonly Stroke[]): Stroke[] {
  const [had, have, got] = [before, mine, theirs].map((list) => new Set(list.map((one) => one.id))) as [Set<string>, Set<string>, Set<string>];
  return [...theirs.filter((one) => have.has(one.id) || !had.has(one.id)), ...mine.filter((one) => !had.has(one.id) && !got.has(one.id))];
}

/** How far a place is from a straight piece. */
function away([[ax, ay], [bx, by]]: [Spot, Spot], x: number, y: number): number {
  const long = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = long ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long)) : 0;
  return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
}
/** Whether the eraser at this place touches a stroke. */
export function hits(stroke: Drawn, x: number, y: number, reach: number): boolean {
  const near = reach + stroke.size / 2;
  const { points } = stroke;
  const all = stroke.shape ? pieces(stroke) : points.map(([bx, by], i): [Spot, Spot] => { const [ax, ay] = points[Math.max(0, i - 1)]!; return [[ax, ay], [bx, by]]; });
  return all.some((one) => away(one, x, y) <= near);
}
