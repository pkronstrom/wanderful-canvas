import { UserError } from "./errors.ts";
import type { Anchor, Drawn, Mark, Note, Shape } from "./shared.ts";

/** So many marks in a project, points in a line, and letters in a comment. */
export const MAX_MARKS = 5000;
const MAX_POINTS = 4000;
const MAX_TEXT = 4000;
const SHAPES: readonly unknown[] = ["line", "arrow", "rect", "ellipse"] satisfies Shape[];

const number = (value: unknown, most = 1e7): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= most;
const anchor = (look: Record<string, unknown>): Anchor => {
  const near = text(look.near, 400);
  return near && number(look.down, 1) && look.down >= 0 && number(look.from) ? { near, down: look.down, from: look.from } : {};
};
const text = (value: unknown, most: number) => (typeof value === "string" && value.trim() ? value.slice(0, most) : undefined);

function drawn(look: Record<string, unknown>): Drawn {
  const { colour, size, points, shape, even } = look;
  if (typeof colour !== "string" || !/^#[0-9a-f]{6}$/i.test(colour) || !number(size, 1e4) || size <= 0) throw new UserError("This mark has no proper look.");
  const good = Array.isArray(points) && points.length > 0 && points.length <= MAX_POINTS && points.every((one) => Array.isArray(one) && one.length === 3 && one.every((value) => number(value)));
  if (!good || (shape !== undefined && (!SHAPES.includes(shape) || points.length !== 2))) throw new UserError("This mark cannot be drawn.");
  return { colour, size, points: points as Drawn["points"], ...(shape ? { shape: shape as Shape } : {}), ...(even ? { even: true } : {}), ...anchor(look) };
}

function note(look: Record<string, unknown>): Note {
  const { kind, x, y, colour, size } = look;
  const words = text(look.text, MAX_TEXT);
  if ((kind !== "pin" && kind !== "text") || !number(x) || !number(y) || !words) throw new UserError("This comment has no words or no place.");
  if (typeof colour !== "string" || !/^#[0-9a-f]{6}$/i.test(colour) || !number(size, 1e4) || size <= 0) throw new UserError("This comment has no proper look.");
  const more = { ...anchor(look), spot: text(look.spot, 100), exchange: text(look.exchange, 100), asked: text(look.asked, 100) };
  return { kind, x, y, colour, size, text: words, ...Object.fromEntries(Object.entries(more).filter(([, value]) => value !== undefined)) };
}

/** What a page sent as a mark, with only what belongs in one. */
export function markOf(sent: unknown): Mark {
  const { id, tab, on, look, removed } = (sent ?? {}) as Record<string, unknown>;
  if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id) || typeof tab !== "string" || !look || typeof look !== "object" || (on !== undefined && typeof on !== "string")) throw new UserError("This is not a mark.");
  const known = look as Record<string, unknown>;
  return { id, tab, ...(on ? { on } : {}), look: "kind" in known ? note(known) : drawn(known), removed: removed === true };
}
