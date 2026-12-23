import { isPoint, kmText, straight } from "./plan.ts";

export type Point = { lat: number; lng: number; /** Metres above the sea. */ ele?: number; /** Seconds. */ time?: number };
/** `parts`: a recording that was stopped and started again has more than one. A planned route has one. */
export type Line = { kind: "track" | "route"; name: string; parts: Point[][] };
export type Mark = { name: string; lat: number; lng: number; ele?: number };
/** `skipped`: points that are no place on earth. `cut`: the file ends in the middle. */
export type Gpx = { lines: Line[]; marks: Mark[]; skipped: number; cut: boolean };

// ---- reading

type Tags = { open(name: string, values: Record<string, string>): void; close(name: string): void; words(text: string): void };
/**
 * Goes through XML once, from start to end. Our own and not the browser's, because this one knows no entities and no other files, so a
 * file can neither grow nor fetch anything, a long one makes no million elements, and it can be tested without a browser.
 * Gives whether the file ends in the middle. Every search goes on from where the last one ended, so no file takes long.
 */
function scan(text: string, tags: Tags): boolean {
  const after = (end: string, from: number) => { const at = text.indexOf(end, from); return at < 0 ? -1 : at + end.length; };
  let at = 0;
  while (at >= 0) {
    const start = text.indexOf("<", at);
    if (start < 0) return false;
    if (start > at) tags.words(plain(text.slice(at, start)));
    if (text.startsWith("<!--", start)) at = after("-->", start + 4);
    else if (text.startsWith("<?", start)) at = after("?>", start + 2);
    else if (text.startsWith("<![CDATA[", start)) {
      at = after("]]>", start + 9);
      if (at >= 0) tags.words(text.slice(start + 9, at - 3));
    } else if (text.startsWith("<!", start)) {
      // What it declares is never used. It may hold a list in brackets, with tags of its own.
      at = after(">", start);
      const list = at < 0 ? -1 : text.slice(start, at).indexOf("[");
      if (list >= 0) at = after("]", start + list);
      if (list >= 0 && at >= 0) at = after(">", at);
    } else at = tag(text, start + 1, tags);
  }
  return true;
}
/** Reads one tag, and gives where it ends. A `>` between quotes does not end it. */
function tag(text: string, start: number, { open, close }: Tags): number {
  const values: Record<string, string> = Object.create(null);
  let [from, at] = [start, start];
  for (; at < text.length; at++) {
    const sign = text[at];
    if (sign === ">") break;
    if (sign !== '"' && sign !== "'") continue;
    const end = text.indexOf(sign, at + 1);
    if (end < 0) return -1;
    const before = text.slice(from, at).trimEnd();
    if (before.endsWith("=")) values[before.slice(0, -1).trimEnd().split(/\s/).at(-1)!] = text.slice(at + 1, end);
    at = end;
    from = end + 1;
  }
  if (at >= text.length) return -1;
  // A name can have the short name of its format in front, as in gpx:trkpt.
  const ends = text[start] === "/";
  const whole = /^[^\s/>]*/.exec(text.slice(ends ? start + 1 : start, Math.min(at, start + 100)))![0];
  const name = whole.slice(whole.indexOf(":") + 1);
  if (ends) close(name);
  else {
    open(name, values);
    if (text[at - 1] === "/") close(name);
  }
  return at + 1;
}
const SIGNS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** The five signs that XML names, and signs by number. Whatever else a file declares stays as it is written. */
const plain = (text: string) =>
  !text.includes("&") ? text : text.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d{1,7})|#x([\da-f]{1,6}));/gi, (all, name?: string, ten?: string, hex?: string) => {
    if (name) return SIGNS[name.toLowerCase()]!;
    const code = ten ? Number(ten) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

const amount = (text: string) => (text.trim() ? Number(text) : NaN);
/** Some devices write -32768 or 65535 when they do not know. */
const heightOf = (text: string) => { const ele = amount(text); return ele > -1000 && ele < 20_000 ? ele : undefined; };
/** Times in GPX are in UTC, also when the file forgets to say so. */
const timeOf = (text: string) => { const said = text.trim(); const ms = Date.parse(/T[^Z+-]*$/i.test(said) ? `${said}Z` : said); return Number.isFinite(ms) ? ms / 1000 : undefined; };
const oneLine = (text: string) => text.slice(0, 1000).replace(/\s+/g, " ").trim().slice(0, 200);

/** Reads a GPX file, also one that is cut off. Throws when it is none. */
export function readGpx(text: string): Gpx {
  const made: Gpx = { lines: [], marks: [], skipped: 0, cut: false };
  const inside: string[] = [];
  let begun = false;
  /** How deep additions of other makers begin. Nothing in them is ours to read. */
  let hidden = 0;
  let line: Line | undefined;
  let point: (Point & { name?: string }) | undefined;
  let words = "";
  const start = (kind: Line["kind"]) => made.lines.push((line = { kind, name: "", parts: kind === "route" ? [[]] : [] }));
  const place = (values: Record<string, string>) => {
    const [lat, lng] = [amount(values.lat ?? ""), amount(values.lon ?? "")];
    if (!isPoint(lat, lng)) return void made.skipped++;
    point = { lat, lng };
    return point;
  };
  const finish = (name: string) => {
    const holder = inside.at(-2);
    if (point && (holder === "trkpt" || holder === "rtept" || holder === "wpt")) {
      if (name === "ele") point.ele = heightOf(words);
      else if (name === "time") point.time = timeOf(words);
      else if (name === "name" && holder === "wpt") point.name = oneLine(words);
    } else if (name === "name" && line && (holder === "trk" || holder === "rte")) line.name = oneLine(words);
    if (name === "wpt" && point) made.marks.push({ name: point.name || `Place ${made.marks.length + 1}`, lat: point.lat, lng: point.lng, ele: point.ele });
    if (name === "trkpt" || name === "rtept" || name === "wpt") point = undefined;
    if (name === "trk" || name === "rte") line = undefined;
  };
  made.cut = scan(text, {
    open(name, values) {
      if (!begun && name !== "gpx") throw new Error("This is not GPX.");
      begun = true;
      if (inside.length > 50) throw new Error("This is nested too deep to be GPX.");
      inside.push(name);
      words = "";
      if (name === "extensions" && !hidden) hidden = inside.length;
      if (hidden) return;
      if (name === "trk") start("track");
      else if (name === "rte") start("route");
      else if (name === "trkseg") line?.parts.push([]);
      else if (name === "wpt") place(values);
      else if ((name === "trkpt" || name === "rtept") && line) {
        const one = place(values);
        if (!line.parts.length) line.parts.push([]);
        if (one) line.parts.at(-1)!.push(one);
      }
    },
    close(name) {
      const depth = inside.lastIndexOf(name);
      if (depth < 0) return;
      // One that was never closed ends with what it is in.
      inside.length = depth + 1;
      if (inside.length < hidden) hidden = 0;
      if (!hidden) finish(name);
      inside.pop();
      if (inside.length < hidden) hidden = 0;
      words = "";
    },
    words(text) { if (!hidden && inside.length > 1 && words.length < 1000) words += text; },
  }) || inside.length > 0;
  if (!begun) throw new Error("This is not GPX.");
  made.lines = made.lines.map((one) => ({ ...one, parts: one.parts.filter((part) => part.length) })).filter((one) => one.parts.length);
  const count = { track: 0, route: 0 };
  for (const one of made.lines) one.name ||= `${one.kind === "track" ? "Track" : "Route"} ${++count[one.kind]}`;
  return made;
}

// ---- measuring

/** A place on the way, with how far it is from the start and its height without the noise. */
export type Height = Point & { km: number; ele: number };
/** `heights`: in stretches, because between two recordings nobody knows how the ground was. `time` and `moving` are seconds. */
export type Measure = { km: number; heights: Height[][]; climb?: { up: number; down: number; high: number; low: number }; time?: number; moving?: number };

/**
 * How climb is worked out. A device is wrong about the height by some metres, up and down again at every point, and adding all of that up
 * can give many times the real climb. So:
 * 1. Each height becomes the average of the points up to 30 m before and after it on the way. A device that writes seldom has too few of
 *    them there, so the next two on each side are used too, as long as they are within 150 m. Points farther apart stay as they are.
 * 2. Going up counts only once it is 5 m from the last low to the next high, and then all of it. The same for down.
 * It leaves out real bumps of less than 5 m, and rounds off a sharp top by some metres. Slow drift of the device over more than 5 m
 * still counts, since nothing in the file tells it from a hill.
 */
const NEAR = 0.03;
const FAR = 0.15;
const BESIDE = 2;
const SWING = 5;
/** Recordings that go on this close to where the last one ended, in km, are one stretch: some devices start a new one at each rest. */
const SAME = 0.1;

export function smooth(heights: readonly Height[]): Height[] {
  const sums = [0];
  for (const { ele } of heights) sums.push(sums.at(-1)! + ele);
  let [from, to] = [0, 0];
  const belongs = (one: number, at: number) => { const far = Math.abs(heights[one]!.km - heights[at]!.km); return far <= NEAR || (far <= FAR && Math.abs(one - at) <= BESIDE); };
  return heights.map((one, at) => {
    while (!belongs(from, at)) from++;
    to = Math.max(to, at);
    while (to + 1 < heights.length && belongs(to + 1, at)) to++;
    return { ...one, ele: (sums[to + 1]! - sums[from]!) / (to + 1 - from) };
  });
}
/** Adds up the ways between lows and highs that are at least `SWING` apart. */
export function climbOf(heights: readonly { ele: number }[]): { up: number; down: number } {
  let [up, down, way] = [0, 0, 0];
  let [low, high] = [heights[0]?.ele ?? 0, heights[0]?.ele ?? 0];
  for (const { ele } of heights) {
    // `way`: 1 while going up, -1 while going down, 0 until the first real change.
    if (way >= 0 && ele > high) high = ele;
    if (way <= 0 && ele < low) low = ele;
    if (way >= 0 && high - ele >= SWING) { if (way) up += high - low; [way, low] = [-1, ele]; }
    else if (way <= 0 && ele - low >= SWING) { if (way) down += high - low; [way, high] = [1, ele]; }
  }
  if (way > 0) up += high - low;
  if (way < 0) down += high - low;
  return { up, down };
}

/** A person who rests still seems to move, because the device is never sure. So speed is taken over 20 seconds or more, in m/s. */
const REST = 0.25;
const AROUND = 10;
function movingIn(points: readonly Point[]): number {
  const timed = points.filter((one): one is Point & { time: number } => one.time !== undefined);
  let [moving, from, to] = [0, 0, 0];
  for (let at = 1; at < timed.length; at++) {
    const [before, now] = [timed[at - 1]!.time, timed[at]!.time];
    while (from < at - 1 && timed[from]!.time < before - AROUND) from++;
    to = Math.max(to, at);
    while (to + 1 < timed.length && timed[to + 1]!.time <= now + AROUND) to++;
    const took = timed[to]!.time - timed[from]!.time;
    if (now > before && took > 0 && (straight(timed[from]!, timed[to]!) * 1000) / took >= REST) moving += now - before;
  }
  return moving;
}
/** From the first to the last time in it, with the rests. */
function timeIn(line: Line): number | undefined {
  const times = line.parts.flatMap((part) => part.flatMap(({ time }) => time ?? []));
  const took = times.at(-1)! - times[0]!;
  return took > 0 ? took : undefined;
}

/** What some lines add up to. The way between two of them, or between two recordings, was not recorded and is not counted. */
export function measure(lines: readonly Line[]): Measure {
  let [km, moving] = [0, 0];
  const raw: Height[][] = [];
  for (const line of lines) {
    let end: Point | undefined;
    for (const part of line.parts) {
      if (!end || straight(end, part[0]!) > SAME) raw.push([]);
      let last: Point | undefined;
      for (const one of part) {
        if (last) km += straight(last, one);
        last = one;
        if (one.ele !== undefined) raw.at(-1)!.push({ ...one, ele: one.ele, km });
      }
      end = last;
      moving += movingIn(part);
    }
  }
  const heights = raw.filter((one) => one.length > 1).map(smooth);
  const climb = heights.reduce<Measure["climb"]>((sum, one) => {
    const { up, down } = climbOf(one);
    let [high, low] = [sum?.high ?? -Infinity, sum?.low ?? Infinity];
    for (const { ele } of one) [high, low] = [Math.max(high, ele), Math.min(low, ele)];
    return { up: (sum?.up ?? 0) + up, down: (sum?.down ?? 0) + down, high, low };
  }, undefined);
  const times = lines.flatMap((one) => timeIn(one) ?? []);
  const time = times.length ? times.reduce((sum, one) => sum + one, 0) : undefined;
  return { km, heights, climb, time, moving: time && Math.min(time, moving) };
}

/** The place at some distance from the start, or the nearest one with a height. */
export function placeAt(heights: readonly Height[], km: number): Height | undefined {
  let [low, high] = [0, heights.length - 1];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (heights[mid]!.km < km) low = mid + 1;
    else high = mid;
  }
  const [before, here] = [heights[low - 1], heights[low]];
  return before && here && km - before.km < here.km - km ? before : here;
}

// ---- drawing

/**
 * At most about `most` points that look like all of them: of each group, the one that stands out most from its neighbours. Only for drawing,
 * never for measuring. `at` says where a point is on the paper.
 */
export function thin<T>(all: readonly T[], most: number, at: (one: T) => [number, number]): T[] {
  if (all.length <= most || all.length < 3) return [...all];
  const groups = Math.max(1, most - 2);
  const size = (all.length - 2) / groups;
  const edge = (group: number) => Math.min(all.length - 1, 1 + Math.floor(group * size));
  const kept = [all[0]!];
  for (let group = 0; group < groups; group++) {
    const [ax, ay] = at(kept.at(-1)!);
    const [from, to, end] = [edge(group), edge(group + 1), edge(group + 2)];
    let [bx, by] = [0, 0];
    const next = all.slice(to, Math.max(to + 1, end));
    for (const one of next) { const [x, y] = at(one); bx += x / next.length; by += y / next.length; }
    let [best, most] = [all[from]!, -1];
    for (let index = from; index < to; index++) {
      const [x, y] = at(all[index]!);
      const area = Math.abs((ax - bx) * (y - ay) - (ax - x) * (by - ay));
      if (area > most) [best, most] = [all[index]!, area];
    }
    kept.push(best);
  }
  return [...kept, all.at(-1)!];
}

/** The lines as they are drawn: at most about `most` points in all. */
export function pathsOf(lines: readonly Line[], most = 20_000): [number, number][][] {
  const parts = lines.flatMap((line) => line.parts);
  const count = parts.reduce((sum, part) => sum + part.length, 0);
  return parts.map((part) => {
    // Over the 180th degree, a line goes on beyond it instead of all the way back around the world.
    let turn = 0;
    const path = part.map(({ lat, lng }, at): [number, number] => {
      const jump = at ? lng - part[at - 1]!.lng : 0;
      if (Math.abs(jump) > 180) turn -= Math.sign(jump) * 360;
      return [lat, lng + turn];
    });
    return thin(path, count > most ? Math.max(2, Math.floor((part.length / count) * most)) : Infinity, (one) => one);
  });
}

// ---- words

export const timeText = (seconds: number) => { const min = Math.round(seconds / 60); return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`; };
export const metres = (ele: number) => `${Math.round(ele).toLocaleString("en")} m`;
/** Tracks say what was done and routes what was planned. Many files hold the same way as both, so they are never added up. */
export const mainLines = ({ lines }: Gpx): Line[] => { const tracks = lines.filter((one) => one.kind === "track"); return tracks.length ? tracks : lines; };
export const countText = (count: number, one: string) => `${count.toLocaleString("en")} ${one}${count === 1 ? "" : "s"}`;
/** In one line, under the small map. */
export function sumOf({ km, climb }: Measure, gpx: Gpx): string {
  return [...(gpx.lines.length ? [kmText(km)] : []), ...(climb ? [`${metres(climb.up)} up`, `${metres(climb.down)} down`] : []), ...(gpx.lines.length ? [] : [countText(gpx.marks.length, "place")]), ...(gpx.cut ? ["ends in the middle"] : [])].join(" · ");
}

const spot = ({ lat, lng }: Point) => `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
/** What an agent is given: the sums and some places on the way, because the file itself is mostly numbers. */
export function wordsFor(lines: readonly Line[], { km, climb, time, moving, heights }: Measure, gpx: Gpx): { label: string; text: string } {
  const some = gpx.marks.slice(0, 50);
  const all = heights.flat();
  const way: (Point & { km?: number })[] = all.length ? all : lines.flatMap((line) => line.parts.flat());
  const stops = [...new Set(Array.from({ length: 21 }, (_, at) => (all.length ? placeAt(all, (all[0]!.km + ((all.at(-1)!.km - all[0]!.km) * at) / 20)) : way[Math.round(((way.length - 1) * at) / 20)])))].filter((one) => !!one);
  if (!lines.length && !some.length) return { label: "", text: "" };
  return {
    label: "a summary of this file",
    text: [
      "From a GPX file, which is only read here and cannot be changed. Names come from the file.",
      ...lines.slice(0, 50).map((one) => `${one.kind === "track" ? "Recorded track" : "Planned route"}: ${one.name}`),
      ...(lines.length > 50 ? [`and ${lines.length - 50} more`] : []),
      ...(lines.length ? [`Distance: ${kmText(km)}`] : []),
      ...(climb ? [`Climb ${metres(climb.up)}, descent ${metres(climb.down)}, highest ${metres(climb.high)}, lowest ${metres(climb.low)}`] : []),
      ...(time ? [`Time ${timeText(time)}, of it moving about ${timeText(moving ?? 0)}`] : []),
      ...(stops.length ? ["Some places on the way, in their order, as latitude, longitude:", ...stops.map((one) => [spot(one), one.km !== undefined && `at ${one.km.toFixed(1)} km`, one.ele !== undefined && `${metres(one.ele)} high`].filter(Boolean).join(" | "))] : []),
      ...(some.length ? ["Marked places:", ...some.map((one) => `${one.name} | ${spot(one)}`)] : []),
      ...(gpx.marks.length > some.length ? [`and ${gpx.marks.length - some.length} more`] : []),
    ].join("\n"),
  };
}
