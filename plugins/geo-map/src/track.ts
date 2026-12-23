import L from "leaflet";
import type { Init } from "../../../src/plugin-api.ts";
import { el, mapOn, remember, resumed, say } from "./frame.ts";
import { countText, type Gpx, type Height, type Line, mainLines, measure, type Measure, metres, pathsOf, placeAt, readGpx, sumOf, thin, timeText, wordsFor } from "./gpx.ts";
import { kmText } from "./plan.ts";

/** A file can hold any number of them, and each would be an element on the page. What is left out is counted there. */
const MOST = 300;

/** Shows a GPX file. It is only read: nothing here sends `save`. */
export function startTrack(init: Init) {
  const { large, look: style } = init;
  const colour = (name: string) => style.colours[name] || "#1d4f80";
  const paper = el("div", { id: "map" });
  const side = el("aside", { ariaLabel: "What is in this file" });
  const sum = el("p", { id: "sum" });
  document.body.append(paper, large ? side : sum);
  const map = mapOn(paper, init);
  const drawn = L.layerGroup().addTo(map);
  const here = L.circleMarker([0, 0], { radius: 7, color: colour("paper"), weight: 2, fillColor: colour("mag"), fillOpacity: 1, interactive: false });

  let gpx: Gpx = { lines: [], marks: [], skipped: 0, cut: false };
  let problem = "";
  /** The lines that are measured. */
  let shown: Line[] = [];

  const fit = () => {
    const all = L.latLngBounds(pathsOf(shown).flat());
    if (!all.isValid() || shown.length === gpx.lines.length) for (const { lat, lng } of gpx.marks) all.extend([lat, lng]);
    if (all.isValid()) map.fitBounds(all, { padding: large ? [40, 40] : [20, 20], maxZoom: 15, animate: false });
    else map.setView([50, 15], large ? 4 : 3, { animate: false });
  };
  const go = (at: { lat: number; lng: number }) => map.setView([at.lat, at.lng], Math.max(map.getZoom(), 14));
  const dot = (at: [number, number], words: string, name: string, more: L.CircleMarkerOptions = {}) => {
    const made = L.circleMarker(at, { radius: 5, color: colour(name), weight: 2, fillColor: colour("paper"), fillOpacity: 1, interactive: large, ...more }).addTo(drawn);
    if (large) made.bindTooltip(el("span", {}, words), { direction: "top" });
  };
  const draw = () => {
    drawn.clearLayers();
    here.remove();
    const others = gpx.lines.filter((one) => !shown.includes(one));
    if (others.length) L.polyline(pathsOf(others), { color: colour("mut"), weight: 2, dashArray: "4 5", interactive: false }).addTo(drawn);
    const paths = pathsOf(shown);
    // A light edge keeps the line apart from the roads under it.
    L.polyline(paths, { color: colour("paper"), weight: 7, opacity: 0.8, interactive: false }).addTo(drawn);
    L.polyline(paths, { color: colour("deep"), weight: 3, interactive: false }).addTo(drawn);
    for (const one of gpx.marks.slice(0, MOST)) dot([one.lat, one.lng], one.name, "mag");
    const [start, end] = [paths[0]?.[0], paths.at(-1)?.at(-1)];
    if (end) dot(end, "End", "deep", { fillColor: colour("deep") });
    if (start) dot(start, "Start", "deep");
  };
  const point = (at: Height) => {
    here.setLatLng([at.lat, at.lng]).addTo(map).bringToFront();
    if (!map.getBounds().contains([at.lat, at.lng])) map.panTo([at.lat, at.lng], { animate: false });
  };

  const choose = (lines: Line[]) => {
    shown = lines;
    fit();
    show();
  };
  const show = () => {
    draw();
    const measured = measure(shown);
    if (!large) return void (sum.textContent = problem || sumOf(measured, gpx));
    say({ type: "selection", ...wordsFor(shown, measured, gpx) });
    side.replaceChildren(...(problem ? [el("p", { role: "alert" }, problem)] : inside(measured)), el("p", { className: "only" }, el("small", {}, "This file is only shown here. Nothing changes it.")));
  };
  const inside = (measured: Measure): Node[] => [
    ...(shown.length ? [figures(measured)] : []),
    ...(measured.climb ? [profile(measured, point)] : shown.length ? [el("p", {}, el("small", {}, "This file does not say how high the way is."))] : []),
    ...(shown.some((one) => one.kind === "route") ? [el("p", {}, el("small", {}, "A planned route is measured in straight lines between its points."))] : []),
    ...(gpx.lines.length > 1 ? [ways()] : []),
    ...(gpx.marks.length ? [marks()] : []),
    ...(gpx.cut ? [el("p", { role: "alert" }, "This file ends in the middle. What could be read is shown.")] : []),
    ...(gpx.skipped ? [el("p", {}, el("small", {}, `${countText(gpx.skipped, "point")} ${gpx.skipped === 1 ? "is" : "are"} no place on earth, and left out.`))] : []),
    el("div", { className: "row" }, el("button", { onclick: fit }, "Show all")),
  ];

  /** Which of the lines is measured, and drawn strongly. */
  const ways = () => {
    const main = mainLines(gpx);
    const all = shown.length === main.length && shown.every((one) => main.includes(one));
    const choice = (words: string, lines: Line[], on: boolean) => {
      const made = el("button", { className: "hit way", onclick: () => { choose(lines); side.querySelector<HTMLElement>(".way[aria-pressed=true]")?.focus(); } }, words);
      made.setAttribute("aria-pressed", String(on));
      return made;
    };
    const kind = main[0]!.kind;
    return el("section", {}, el("h2", {}, "In this file"),
      ...(main.length > 1 ? [choice(`All ${countText(main.length, kind)}`, main, all)] : []),
      ...gpx.lines.slice(0, MOST).map((one) => choice(`${one.name}${one.kind === kind ? "" : `, ${one.kind}`}`, [one], shown.length === 1 && shown[0] === one)), ...more(gpx.lines.length));
  };
  const marks = () => el("section", {}, el("h2", {}, "Marked places"), ...gpx.marks.slice(0, MOST).map((one) => el("button", { className: "hit", title: "Show on the map", onclick: () => go(one) }, one.name, one.ele !== undefined && el("small", {}, metres(one.ele)))), ...more(gpx.marks.length));
  const more = (count: number) => (count > MOST ? [el("p", {}, el("small", {}, `And ${(count - MOST).toLocaleString("en")} more, not listed.`))] : []);

  const read = (text: string) => {
    problem = "";
    try {
      gpx = readGpx(text);
      if (!gpx.lines.length && !gpx.marks.length) problem = gpx.cut ? "This file is broken, and no places could be read from it." : "There are no places in this file.";
    } catch {
      gpx = { lines: [], marks: [], skipped: 0, cut: false };
      problem = text.trim() ? "This file could not be read as GPX." : "This file is empty.";
    }
    shown = mainLines(gpx);
  };

  read(init.text);
  if (!large || !resumed(map, init.view)) fit();
  if (large) remember(map);
  new ResizeObserver(() => { map.invalidateSize({ animate: false }); if (!large) fit(); }).observe(paper);
  show();
  return {
    // An agent can propose an order for a map, and here is nothing that could take one.
    propose: () => {},
    data: (text: string, _: number) => {
      read(text);
      if (!large) fit();
      show();
    },
  };
}

function figures({ km, climb, time, moving }: Measure): HTMLElement {
  const one = (name: string, value: string) => el("div", {}, el("dt", {}, name), el("dd", {}, value));
  return el("dl", {},
    one("Distance", kmText(km)),
    ...(climb ? [one("Climb", metres(climb.up)), one("Descent", metres(climb.down)), one("Highest", metres(climb.high)), one("Lowest", metres(climb.low))] : []),
    ...(time ? [one("Time", timeText(time)), one("Moving", timeText(moving ?? 0))] : []));
}

const [WIDE, HIGH] = [600, 100];
/** The heights along the way. It is a slider, so that it works by mouse, finger and keyboard. */
function profile({ km, heights, climb }: Measure, point: (at: Height) => void): HTMLElement {
  // Flat ground should look flat, and not like mountains of one metre.
  const span = Math.max(climb!.high - climb!.low, 30);
  const x = (at: number) => (km ? (at / km) * WIDE : 0);
  const y = (ele: number) => HIGH - 4 - ((ele - climb!.low) / span) * (HIGH - 8);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${WIDE} ${HIGH}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const path = (name: string, d: string) => {
    const made = document.createElementNS("http://www.w3.org/2000/svg", "path");
    made.setAttribute("class", name);
    made.setAttribute("d", d);
    svg.append(made);
  };
  const all = heights.flat();
  let [ground, line] = ["", ""];
  for (const stretch of heights) {
    const points = thin(stretch, Math.max(2, Math.ceil((stretch.length / all.length) * WIDE)), (one) => [x(one.km), y(one.ele)]);
    const way = points.map((one) => `${x(one.km).toFixed(1)} ${y(one.ele).toFixed(1)}`).join("L");
    line += `M${way}`;
    ground += `M${x(points[0]!.km).toFixed(1)} ${HIGH}L${way}L${x(points.at(-1)!.km).toFixed(1)} ${HIGH}Z`;
  }
  path("ground", ground);
  path("height", line);

  const said = (at: Height) => `${kmText(at.km)}, ${metres(at.ele)} high`;
  const words = el("p", { className: "place" }, "Point at the heights to see the place on the map.");
  const cursor = el("i", { hidden: true });
  const slider = el("div", { className: "profile", tabIndex: 0, role: "slider", ariaLabel: "Place on the way", ariaValueMin: "0", ariaValueMax: km.toFixed(2), ariaValueNow: "0", ariaValueText: said(all[0]!) }, svg, cursor);
  let now = 0;
  const to = (wanted: number) => {
    now = Math.max(0, Math.min(km, wanted));
    const at = placeAt(all, now)!;
    cursor.hidden = false;
    cursor.style.left = `${(x(at.km) / WIDE) * 100}%`;
    Object.assign(slider, { ariaValueNow: at.km.toFixed(2), ariaValueText: said(at) });
    words.textContent = said(at);
    point(at);
  };
  const under = (event: PointerEvent) => { const box = slider.getBoundingClientRect(); to(((event.clientX - box.left) / box.width) * km); };
  slider.onpointermove = under;
  slider.onpointerdown = under;
  slider.onkeydown = (event) => {
    const step: Record<string, number> = { ArrowRight: 0.01, ArrowUp: 0.01, ArrowLeft: -0.01, ArrowDown: -0.01, PageUp: 0.1, PageDown: -0.1, Home: -1, End: 1 };
    if (!(event.key in step) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    to(now + step[event.key]! * km);
  };
  return el("section", { ariaLabel: "Heights" }, slider, el("p", { className: "ends" }, el("small", {}, "Start"), words, el("small", {}, kmText(km))));
}
