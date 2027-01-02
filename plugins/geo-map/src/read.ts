import type { FileReader } from "../../../src/plugin-api.ts";
import { type Line, mainLines, measure, readGpx, sumOf } from "./gpx.ts";
import { type Feature, kmText, type Place, type Plan, placeOf, readPlan, stepsOf, timeText, totalOf } from "./plan.ts";

/** More names than this tell nobody more, and the file has them all. */
const MOST = 300;
const plain = (text: string) => text.replace(/\s+/g, " ").trim().replace(/([\\`*_[\]<>#|~])/g, "\\$1");
const count = (many: number, one: string) => `${many.toLocaleString("en")} ${one}${many === 1 ? "" : "s"}`;
const list = (all: readonly string[], mark: (at: number) => string) => [...all.slice(0, MOST).map((one, at) => `${mark(at)} ${one}`), ...(all.length > MOST ? [`\n${all.length - MOST} more.`] : [])].join("\n");
const bullets = (all: readonly string[]) => list(all, () => "-");
const section = (title: string, words: string) => (words ? `## ${title}\n\n${words}` : "");

/** A map in words: its stops in their order and what lies between them. No coordinates: they are long, and the file has them. */
export function wordsOfPlan(plan: Plan, title: string): string {
  const steps = stepsOf(plan);
  const way = (at: number) => { const step = steps[at]; return !step ? "" : step.leg?.line ? ` (${kmText(step.leg.km!)}, ${timeText(60 * step.leg.min!)} ${plain(step.leg.mode)} to the next)` : ` (${kmText(step.straight)} in a straight line to the next)`; };
  const aside = plan.places.filter(({ id }) => !plan.order.includes(id));
  const total = totalOf(plan);
  const other = new Map<string, number>();
  for (const one of plan.rest) { const kind = shapeOf(one); other.set(kind, (other.get(kind) ?? 0) + 1); }
  return [
    `# ${plain(title)}`,
    plan.places.length || plan.rest.length ? `A map with ${[plan.order.length && count(plan.order.length, "stop"), aside.length && count(aside.length, plan.order.length ? "other place" : "place"), ...[...other].map(([kind, many]) => count(many, kind))].filter(Boolean).join(", ")}.${total ? ` The route: ${plain(total)}.` : ""}` : "An empty map.",
    section("Stops in their order", list(plan.order.map((id, at) => `${plain(placeOf(plan, id).name)}${way(at)}`), (at) => `${at + 1}.`)),
    section(plan.order.length ? "Not on the route" : "Places", bullets(aside.map((one: Place) => plain(one.name)))),
    section("Lines and areas", bullets(plan.rest.flatMap((one) => { const name = one.properties?.name ?? one.properties?.title; return typeof name === "string" && name.trim() ? [`${plain(name.slice(0, 200))} (${shapeOf(one)})`] : []; }))),
  ].filter(Boolean).join("\n\n");
}
const shapeOf = ({ geometry }: Feature) => (/Line/.test(geometry?.type ?? "") ? "line" : /Polygon/.test(geometry?.type ?? "") ? "area" : "other shape");

/** A recorded or planned way in words. */
export function wordsOfGpx(text: string, title: string): string {
  const gpx = readGpx(text);
  const main = mainLines(gpx);
  const about = (lines: readonly Line[]) => { const made = measure(lines); return [sumOf(made, gpx), made.time && `${timeText(made.time)} from start to end`, made.moving && `${timeText(made.moving)} moving`, made.climb && `between ${Math.round(made.climb.low)} and ${Math.round(made.climb.high)} m above the sea`].filter(Boolean).join(", "); };
  const began = main.flatMap(({ parts }) => parts.flat()).find((one) => one.time !== undefined)?.time;
  return [
    `# ${plain(title)}`,
    main.length ? `${began === undefined ? "" : `Recorded on ${new Date(began * 1000).toISOString().slice(0, 10)}. `}${about(main)}.${gpx.cut ? " The file ends in the middle." : ""}` : gpx.marks.length ? "Places without a way between them." : "There is no way and no place in it.",
    main.length > 1 ? section("Tracks and routes", bullets(main.map((one) => `${plain(one.name)}: ${about([one])}`))) : main[0] && !/^(Track|Route) 1$/.test(main[0].name) ? `Its name: ${plain(main[0].name)}.` : "",
    section("Places", bullets(gpx.marks.map((one) => plain(one.name)))),
  ].filter(Boolean).join("\n\n");
}

export default (({ name, bytes }) => {
  const text = new TextDecoder().decode(bytes);
  const title = name.replace(/\.[^.]+$/, "");
  return { text: /\.gpx$/i.test(name) ? wordsOfGpx(text, title) : wordsOfPlan(readPlan(text), title) };
}) satisfies FileReader;
