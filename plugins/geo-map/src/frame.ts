import L from "leaflet";
import type { Init, Said, WebAnswer } from "../../../src/plugin-api.ts";
import { isPoint, OSM } from "./plan.ts";

/** Makes an element. Words go in as text, never as HTML: names come from searches, files and agents. */
export function el<K extends keyof HTMLElementTagNameMap>(name: K, more: Partial<Omit<HTMLElementTagNameMap[K], "style">> & Record<string, unknown> = {}, ...inside: (Node | string | false | undefined)[]): HTMLElementTagNameMap[K] {
  const made = document.createElement(name);
  for (const [key, value] of Object.entries(more)) if (value !== undefined) key in made ? ((made as unknown as Record<string, unknown>)[key] = value) : made.setAttribute(key, String(value));
  made.append(...inside.filter((one): one is Node | string => !!one || one === ""));
  return made;
}

type Got = { json?: unknown; mime?: string; data?: string };
let port: MessagePort;
let asks = 0;
const waiting = new Map<number, { done: (answer: Got) => void; fail: (error: Error) => void }>();
export const ask = (what: string, values: Record<string, unknown>) =>
  new Promise<Got>((done, fail) => {
    waiting.set(++asks, { done, fail });
    say({ type: "ask", id: asks, what, values });
  });
/** Everything after the start goes through this port. */
export const talkThrough = (one: MessagePort) => void (port = one);
export const say = (said: Said) => port.postMessage(said);
export function answered(id: number, answer?: WebAnswer, error?: string): void {
  const one = waiting.get(id);
  waiting.delete(id);
  if (error !== undefined) one?.fail(new Error(error));
  else one?.done(answer as WebAnswer);
}

export function dress({ large, look: style }: Init): void {
  for (const [name, colour] of Object.entries(style.colours)) document.documentElement.style.setProperty(`--${name}`, colour);
  Object.assign(document.documentElement.style, { fontFamily: style.font, fontSize: `${13 * style.text}px`, colorScheme: style.dark ? "dark" : "light" });
  document.body.classList.toggle("dark", style.dark);
  document.body.classList.toggle("large", large);
}

/** The empty map, with pictures of streets where the user allowed them. */
export function mapOn(paper: HTMLElement, { large, may }: Init): L.Map {
  const map = L.map(paper, { zoomControl: false, attributionControl: large, dragging: large, scrollWheelZoom: large, doubleClickZoom: large, boxZoom: large, keyboard: large, touchZoom: large, fadeAnimation: false, zoomAnimation: large, maxZoom: 19, minZoom: 1, worldCopyJump: true });
  map.attributionControl?.setPrefix("Leaflet");
  if (large) L.control.zoom({ position: "topright" }).addTo(map), L.control.scale({ imperial: false }).addTo(map);
  if (may.tiles) {
    const Tiles = L.GridLayer.extend({
      createTile({ x, y, z }: L.Coords, done: L.DoneCallback) {
        const tile = el("img", { alt: "" });
        ask("tiles", { x, y, z }).then(({ mime, data }) => { if (!mime || !data) throw new Error("no picture"); tile.src = `data:${mime};base64,${data}`; done(undefined, tile); }, (error) => done(error, tile));
        return tile;
      },
    });
    new (Tiles as unknown as new (options: L.GridLayerOptions) => L.GridLayer)({ attribution: may.tiles === "tile.openstreetmap.org" ? OSM : `Map: ${may.tiles}`, noWrap: false }).addTo(map);
  } else {
    // Without map pictures: a plain grid, so that moving and zooming can be seen.
    const Grid = L.GridLayer.extend({ createTile: () => el("div", { className: "cell" }) });
    new (Grid as unknown as new () => L.GridLayer)().addTo(map);
  }
  return map;
}
/** Shows what was looked at last time, when that is known. */
function resumed(map: L.Map, view: string): boolean {
  let last: { lat: number; lng: number; zoom: number } | undefined;
  try {
    last = JSON.parse(view);
  } catch {}
  if (!last || !isPoint(last.lat, last.lng) || !Number.isFinite(last.zoom)) return false;
  map.setView([last.lat, last.lng], last.zoom);
  return true;
}
/**
 * Fits the map to what it shows until the user moves it, because the box or the window may get its size only later. Then it is left alone,
 * and in full the place is remembered. `lost`: whether nothing of it is in sight at a place that was remembered.
 */
export function keep(map: L.Map, paper: HTMLElement, { large, view, fit, lost }: { large: boolean; view: string; fit: () => void; lost: () => boolean }): void {
  let moved = large && resumed(map, view);
  let fitting = false;
  const all = () => { fitting = true; fit(); fitting = false; };
  if (!moved) all();
  map.on("movestart", () => { if (!fitting) moved = true; });
  if (large) map.on("moveend", () => { if (!moved) return; const { lat, lng } = map.getCenter(); say({ type: "state", text: JSON.stringify({ lat, lng, zoom: map.getZoom() }) }); });
  let first = true;
  new ResizeObserver(() => {
    map.invalidateSize({ animate: false });
    if (first && paper.clientWidth && paper.clientHeight) {
      first = false;
      if (moved && lost()) moved = false;
    }
    if (!large || !moved) all();
  }).observe(paper);
}
