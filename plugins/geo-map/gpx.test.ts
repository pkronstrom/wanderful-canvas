import { expect, test } from "bun:test";
import { climbOf, type Height, mainLines, measure, pathsOf, placeAt, readGpx, smooth, sumOf, thin, timeText, wordsFor } from "./src/gpx.ts";
import { straight } from "./src/plan.ts";

const file = (inside: string) => `<?xml version="1.0"?>\n<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">${inside}</gpx>`;
/** One degree of latitude is 111.195 km, so metres to the north are easy to say. */
const north = (metres: number) => metres / 111_195;
const at = (metres: number, ele?: number, seconds?: number) => `<trkpt lat="${60 + north(metres)}" lon="24">${ele === undefined ? "" : `<ele>${ele}</ele>`}${seconds === undefined ? "" : `<time>${new Date(1.75e12 + seconds * 1000).toISOString()}</time>`}</trkpt>`;
const track = (...parts: string[]) => `<trk>${parts.map((one) => `<trkseg>${one}</trkseg>`).join("")}</trk>`;
const quick = (run: () => void, most = 2000) => { const from = performance.now(); run(); expect(performance.now() - from).toBeLessThan(most); };

test("tracks with parts, routes and places are read, also with a short name in front and additions of other makers", () => {
  const gpx = readGpx(file(`<metadata><name>Not this</name></metadata>
    <wpt lat="60.1" lon='24.9'><ele>12</ele><name>Hut &amp; well &#x2764; <![CDATA[<b>]]></name></wpt><wpt lat="60" lon="24"/>
    <rte><name>Plan</name><rtept lat="60" lon="24"><name>Not the route</name></rtept><rtept lon="25" lat="61"/></rte>
    <trk><name>Day
      1</name><trkseg>${at(0, 5)}<trkpt note="a > b" lat="60.5" lon="24"><ele>7</ele><extensions><ele>999</ele><x:trkpt lat="1" lon="1"/></extensions></trkpt></trkseg><trkseg/><trkseg>${at(50)}</trkseg></trk>`));
  expect(gpx.marks).toEqual([{ name: "Hut & well ❤ <b>", lat: 60.1, lng: 24.9, ele: 12 }, { name: "Place 2", lat: 60, lng: 24, ele: undefined }]);
  expect(gpx.lines.map((one) => [one.kind, one.name, one.parts.map((part) => part.length)])).toEqual([["route", "Plan", [2]], ["track", "Day 1", [2, 1]]]);
  expect(gpx.lines[1]!.parts[0]![1]).toEqual({ lat: 60.5, lng: 24, ele: 7 });
  expect([gpx.cut, gpx.skipped]).toEqual([false, 0]);
  expect(readGpx('<g:gpx xmlns:g="x"><g:trk><g:trkseg><g:trkpt lat="1" lon="2"></g:trkpt></g:trkseg></g:trk></g:gpx>').lines[0]!.parts[0]).toEqual([{ lat: 1, lng: 2 }]);
});

test("what is broken is left out, and a file that ends in the middle gives what is there", () => {
  const bad = readGpx(file(track('<trkpt lat="91" lon="0"/><trkpt lat="" lon="0"/><trkpt/><trkpt lat="1" lon="2"><ele>-32768</ele><time>soon</time></trkpt>')));
  expect([bad.skipped, bad.lines[0]!.parts]).toEqual([3, [[{ lat: 1, lng: 2, ele: undefined, time: undefined }]]]);
  const whole = file(track(at(0, 1) + at(10, 2) + at(20, 3)));
  for (let end = whole.length - 1; end > 120; end--) expect(readGpx(whole.slice(0, end)).cut).toBe(true);
  expect(readGpx(whole.slice(0, whole.lastIndexOf("<trkpt"))).lines[0]!.parts[0]).toHaveLength(2);
  expect(readGpx(file("")).lines).toEqual([]);
  for (const none of ["", "words", "{}", "<html><trk/></html>", "<kml/>"]) expect(() => readGpx(none)).toThrow();
});

test("a file cannot grow, and made to be slow it is not", () => {
  const grows = '<!DOCTYPE gpx [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;"><!ENTITY f SYSTEM "file:///etc/passwd">]>' + file('<wpt lat="1" lon="2"><name>&b;&f;&constructor;</name></wpt>');
  expect(readGpx(grows).marks[0]!.name).toBe("&b;&f;&constructor;");
  const many = (text: string) => text.repeat(1_500_000 / text.length);
  for (const text of ["<!--", "<!x>", "<![CDATA[", '<a b="', "<a ", "</b>", "<a></b>", "<!x[", "<a>", "<trk>", "&", " ", "<trkseg>", '<wpt lat="1" lon="2"/>']) quick(() => { try { readGpx(`<gpx>${many(text)}`); } catch {} });
});

test("the known climb of a hill walk comes out right, whatever the noise", () => {
  // Up 300, down 150, up 150, down 250, up 80, down 130: 530 m up and 530 m down.
  const knots = [[0, 200], [3000, 500], [5000, 350], [7000, 500], [9000, 250], [10000, 330], [12000, 200]] as const;
  const real = (way: number) => { const next = Math.max(1, knots.findIndex(([to]) => way <= to)); const [[a, low], [b, high]] = [knots[next - 1]!, knots[next]!]; return low + ((high - low) * (way - a)) / (b - a); };
  let seed = 7;
  const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const noise = () => Math.sqrt(-2 * Math.log(chance())) * Math.cos(2 * Math.PI * chance());
  const climb = (step: number, jitter: number, drift = 0) => {
    let slow = 0;
    const heights: string[] = [];
    let naive = 0;
    let last = 200;
    for (let way = 0; way <= 12000; way += step) {
      slow = 0.98 * slow + 0.2 * drift * noise();
      const ele = real(way) + jitter * noise() + slow;
      naive += Math.max(0, ele - last);
      last = ele;
      heights.push(at(way, ele));
    }
    return { ...measure(readGpx(file(track(heights.join("")))).lines).climb!, naive };
  };
  for (const [step, jitter, drift] of [[1.4, 0, 0], [1.4, 0.3, 0], [1.4, 3, 0], [1.4, 2, 2], [6, 2, 2], [50, 1, 0], [50, 2, 0]] as const) {
    const { up, down } = climb(step, jitter, drift);
    // With few points, the sharp tops of this made-up hill are rounded off more.
    const off = 530 * (step > 30 ? 0.07 : 0.04);
    expect(Math.abs(up - 530)).toBeLessThan(off);
    expect(Math.abs(down - 530)).toBeLessThan(off);
  }
  // What adding up every little step would have said.
  expect(climb(1.4, 3).naive).toBeGreaterThan(10_000);
});

test("flat ground has no climb, and points far apart keep their heights", () => {
  const flat = Array.from({ length: 5000 }, (_, step) => at(step * 1.4, 100 + ((step * 7919) % 7) - 3)).join("");
  expect(measure(readGpx(file(track(flat))).lines).climb).toMatchObject({ up: 0, down: 0 });
  // One point each 60 m, as bike computers write them, wrong by up to 3 m: adding up would say about 1700 m.
  const seldom = Array.from({ length: 1700 }, (_, step) => at(step * 60, 100 + ((step * 7919) % 7) - 3)).join("");
  expect(measure(readGpx(file(track(seldom))).lines).climb!.up).toBeLessThan(10);
  const steps = [100, 200, 150, 153, 149, 250].map((ele, way) => at(way * 500, ele)).join("");
  expect(measure(readGpx(file(track(steps))).lines).climb).toEqual({ up: 201, down: 51, high: 250, low: 100 });
  expect(climbOf([])).toEqual({ up: 0, down: 0 });
  expect(smooth([])).toEqual([]);
});

test("the way between two recordings is not counted, and rests that cut one hill in pieces do not flatten it", () => {
  const apart = measure(readGpx(file(track(at(0, 100) + at(1000, 100), at(9000, 900) + at(10000, 900)))).lines);
  expect([Math.round(apart.km * 1000), apart.climb!.up, apart.climb!.high, apart.heights.length]).toEqual([2000, 0, 900, 2]);
  const pieces = Array.from({ length: 50 }, (_, one) => at(one * 40, one * 3) + at(one * 40 + 40, one * 3 + 3));
  expect(measure(readGpx(file(track(...pieces))).lines).climb!.up).toBeGreaterThan(140);
  expect(measure(readGpx(file(track(at(0) + at(10)))).lines).climb).toBeUndefined();
});

test("time has the rests in it and moving time does not", () => {
  const walk = (from: number, start: number) => Array.from({ length: 601 }, (_, second) => at(from + second * 1.4, undefined, start + second)).join("");
  // Ten minutes on foot, ten of rest with a device that wavers by two metres, ten on foot.
  const rest = Array.from({ length: 598 }, (_, second) => at(840 + (second % 2) * 2, undefined, 601 + second)).join("");
  const { time, moving } = measure(readGpx(file(track(walk(0, 0) + rest + walk(840, 1200)))).lines);
  expect(time).toBe(1800);
  expect(Math.abs(moving! - 1200)).toBeLessThan(30);
  // A device that stops by itself writes nothing while it rests.
  expect(measure(readGpx(file(track(walk(0, 0) + walk(842, 4000)))).lines)).toMatchObject({ time: 4600, moving: 1200 });
  expect(measure(readGpx(file(track(at(0, 1) + at(10, 1)))).lines).time).toBeUndefined();
  expect(measure(readGpx(file(track(at(0, 1, 50) + at(10, 1, 50)))).lines).time).toBeUndefined();
  expect(readGpx(file('<trk><trkseg><trkpt lat="1" lon="1"><time>2025-06-01T09:00:00</time></trkpt></trkseg></trk>')).lines[0]!.parts[0]![0]!.time).toBe(Date.UTC(2025, 5, 1, 9) / 1000);
  expect([timeText(59 * 60), timeText(3599), timeText(19_920)]).toEqual(["59 min", "1 h 0 min", "5 h 32 min"]);
});

test("a hundred thousand points are measured whole and drawn thin", () => {
  const text = file(track(Array.from({ length: 100_000 }, (_, one) => at(one * 3, 100 + 50 * Math.sin(one / 500), one * 2)).join("")));
  quick(() => {
    const { lines } = readGpx(text);
    expect(Math.round(measure(lines).km * 10)).toBe(3000);
    const [path] = pathsOf(lines);
    expect(path!.length).toBeLessThanOrEqual(20_000);
    expect([path![0]![0], path!.at(-1)![0]]).toEqual([60, 60 + north(99_999 * 3)]);
  }, 5000);
});

test("thinning keeps the ends and what stands out", () => {
  const line = Array.from({ length: 1000 }, (_, one): [number, number] => [one, one === 777 ? 50 : 0]);
  const few = thin(line, 20, (one) => one);
  expect(few).toHaveLength(20);
  expect(few).toContainEqual([777, 50]);
  expect([few[0], few.at(-1)]).toEqual([line[0]!, line.at(-1)!]);
  expect(thin(line, 5000, (one) => one)).toEqual(line);
});

test("a line over the 180th degree goes on, and its length is right", () => {
  const { lines } = readGpx(file(track('<trkpt lat="0" lon="179.9"/><trkpt lat="0" lon="-179.9"/><trkpt lat="0" lon="179.9"/>')));
  expect(pathsOf(lines)[0]!.map(([, lng]) => Math.round(lng * 10) / 10)).toEqual([179.9, 180.1, 179.9]);
  expect(Math.round(measure(lines).km)).toBe(44);
});

test("the same way as track and as route is counted once", () => {
  const gpx = readGpx(file(`<rte><rtept lat="60" lon="24"/><rtept lat="61" lon="24"/></rte>${track(at(0, 1) + at(1000, 21))}`));
  expect(sumOf(measure(mainLines(gpx)), gpx)).toBe("1.00 km · 20 m up · 0 m down");
  expect(mainLines({ ...gpx, lines: gpx.lines.slice(0, 1) })[0]!.name).toBe("Route 1");
});

test("a place on the way is the nearest one, and an agent gets a summary instead of all points", () => {
  const heights = [0, 1, 5].map((km): Height => ({ km, ele: km, lat: 0, lng: 0 }));
  expect([-1, 0.4, 2, 4, 9].map((km) => placeAt(heights, km)!.km)).toEqual([0, 0, 1, 5, 5]);
  expect(placeAt([], 1)).toBeUndefined();
  const gpx = readGpx(file(`<wpt lat="60" lon="24"><name>Hut\n\n\`\`\`</name></wpt>${track(Array.from({ length: 5000 }, (_, one) => at(one, one / 10, one)).join(""))}`));
  const { text } = wordsFor(gpx.lines, measure(gpx.lines), gpx);
  expect(text).toContain("Distance: 5.00 km");
  expect(text).toContain("Hut ``` | 60.00000, 24.00000");
  expect(text.length).toBeLessThan(2000);
  expect(straight({ lat: 60, lng: 24 }, { lat: 60 + north(1000), lng: 24 })).toBeCloseTo(1, 3);
});
