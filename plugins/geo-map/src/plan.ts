import distance from "@turf/distance";

export type Place = { id: string; name: string; lat: number; lng: number; /** Where it is from, such as the search it was found with. */ from?: string; more?: Record<string, unknown> };
/** Directions from one stop to the next. Without a line, the provider found no way. */
export type Leg = { from: string; to: string; mode: string; by: string; km?: number; min?: number; line?: [number, number][] };
/** `rest`: what else is in the file. It is drawn and kept as it is. */
export type Plan = { places: Place[]; order: string[]; legs: Leg[]; rest: Feature[]; raw: Record<string, unknown> };
type Feature = { type: "Feature"; id?: unknown; geometry: { type: string; coordinates?: unknown } | null; properties?: Record<string, unknown> | null };

export const newId = () => Math.random().toString(36).slice(2, 7).padEnd(5, "0");
const isPoint = (lat: unknown, lng: unknown) => typeof lat === "number" && typeof lng === "number" && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
const round = (value: number) => Math.round(value * 1e6) / 1e6;

/** Reads a GeoJSON file, ours or anybody's. Throws when it is none. */
export function readPlan(text: string): Plan {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (raw?.type === "Feature" || (raw && typeof raw.type === "string" && "coordinates" in raw)) return readPlan(JSON.stringify({ type: "FeatureCollection", features: [raw.type === "Feature" ? raw : { type: "Feature", geometry: raw, properties: {} }] }));
  if (raw?.type !== "FeatureCollection" || !Array.isArray(raw.features)) throw new Error("This is not GeoJSON.");
  const plan: Plan = { places: [], order: [], legs: [], rest: [], raw };
  const ids = new Set<string>();
  for (const one of raw.features as Feature[]) {
    const [lng, lat] = one?.geometry?.type === "Point" && Array.isArray(one.geometry.coordinates) ? one.geometry.coordinates : [];
    const { name, title, from, ...more } = (one?.properties ?? {}) as Record<string, unknown>;
    if (isPoint(lat, lng)) {
      let id = typeof one.id === "string" || typeof one.id === "number" ? String(one.id) : newId();
      while (ids.has(id)) id = newId();
      ids.add(id);
      plan.places.push({ id, name: String(name ?? title ?? `Place ${plan.places.length + 1}`).slice(0, 200), lat, lng, from: typeof from === "string" ? from : undefined, more: Object.keys(more).length ? more : undefined });
    } else if (more.leg && typeof (more.leg as Leg).from === "string") {
      const { from, to, mode, by, km, min } = more.leg as Leg;
      plan.legs.push({ from, to, mode, by, km, min, line: one.geometry?.type === "LineString" ? (one.geometry.coordinates as [number, number][]) : undefined });
    } else if (one) plan.rest.push(one);
  }
  const order = (raw.plan as { order?: unknown } | undefined)?.order;
  plan.order = Array.isArray(order) ? [...new Set(order.map(String))].filter((id) => ids.has(id)) : [];
  return tidy(plan);
}

/** Directions stay only for stops that still follow each other. */
const tidy = (plan: Plan): Plan => {
  const pairs = new Set(plan.order.slice(1).map((to, at) => `${plan.order[at]} ${to}`));
  return { ...plan, legs: plan.legs.filter((leg) => pairs.has(`${leg.from} ${leg.to}`)) };
};
export const placeOf = (plan: Plan, id: string) => plan.places.find((one) => one.id === id)!;
/** Great-circle distance. Nobody can walk it, so it is always called an estimate. */
export const straight = (a: Pick<Place, "lat" | "lng">, b: Pick<Place, "lat" | "lng">) => distance([a.lng, a.lat], [b.lng, b.lat], { units: "kilometers" });
export const kmText = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 2 : 1)} km`);

export type Step = { from: Place; to: Place; straight: number; leg?: Leg };
export const stepsOf = (plan: Plan): Step[] =>
  plan.order.slice(1).map((id, at) => {
    const [from, to] = [placeOf(plan, plan.order[at]!), placeOf(plan, id)];
    return { from, to, straight: straight(from, to), leg: plan.legs.find((leg) => leg.from === from.id && leg.to === to.id) };
  });

/** What the route adds up to, and how sure that is. */
export function totalOf(plan: Plan): string {
  const steps = stepsOf(plan);
  if (!steps.length) return "";
  const known = steps.filter(({ leg }) => leg?.line);
  if (!known.length) return `${kmText(steps.reduce((sum, step) => sum + step.straight, 0))} in straight lines`;
  const km = kmText(known.reduce((sum, { leg }) => sum + leg!.km!, 0));
  const { mode, by } = known[0]!.leg!;
  const missing = steps.length - known.length;
  return `${km}, ${Math.round(known.reduce((sum, { leg }) => sum + leg!.min!, 0))} min by ${mode}, from ${by}${missing ? `. ${missing} of ${steps.length} legs have no directions and are left out` : ""}`;
}

/** The nearest one next, from the first stop on. A guess that is often good, not the shortest way. */
export function suggest(plan: Plan): string[] {
  const left = plan.places.map((one) => one.id).filter((id) => (plan.order.length > 1 ? plan.order.includes(id) : true));
  const first = plan.order[0] ?? left[0];
  if (!first) return [];
  const done = [first];
  left.splice(left.indexOf(first), 1);
  while (left.length) {
    const here = placeOf(plan, done.at(-1)!);
    left.sort((a, b) => straight(here, placeOf(plan, a)) - straight(here, placeOf(plan, b)));
    done.push(left.shift()!);
  }
  return done;
}

export const withPlace = (plan: Plan, place: Place, stop = true): Plan => ({ ...plan, places: [...plan.places, place], order: stop ? [...plan.order, place.id] : plan.order });
export const withOrder = (plan: Plan, order: string[]): Plan => tidy({ ...plan, order });
export const without = (plan: Plan, id: string): Plan => tidy({ ...plan, places: plan.places.filter((one) => one.id !== id), order: plan.order.filter((one) => one !== id) });

/** The file, with its summary first, so that it can also be read without this plugin. */
export function writePlan(plan: Plan): string {
  const { summary: _, plan: __, features: ___, type: ____, ...others } = plan.raw;
  const spot = (one: Place) => `${one.name} (${round(one.lat)}, ${round(one.lng)})`;
  const aside = plan.places.filter((one) => !plan.order.includes(one.id));
  return `${JSON.stringify({
    type: "FeatureCollection",
    summary: [...plan.order.map((id, at) => `${at + 1}. ${spot(placeOf(plan, id))}`), ...(aside.length ? [`Not on the route: ${aside.map(spot).join("; ")}`] : []), ...(plan.order.length > 1 ? [`Route: ${totalOf(plan)}`] : [])],
    ...others,
    plan: { order: plan.order },
    features: [
      ...plan.places.map(({ id, name, lat, lng, from, more }) => ({ type: "Feature", id, geometry: { type: "Point", coordinates: [round(lng), round(lat)] }, properties: { name, ...(from ? { from } : {}), ...more } })),
      ...plan.legs.map(({ line, ...leg }) => ({ type: "Feature", geometry: line ? { type: "LineString", coordinates: line } : null, properties: { leg } })),
      ...plan.rest,
    ],
  }, null, 2)}\n`;
}

/** Coordinates as people paste them: "60.1675, 24.9525", also with N, S, E and W. */
export function readSpot(text: string): { lat: number; lng: number } | undefined {
  const found = /^\s*\(?\s*([-+]?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*([-+]?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*\)?\s*$/i.exec(text);
  if (!found) return undefined;
  const lat = Number(found[1]) * (/s/i.test(found[2] ?? "") ? -1 : 1);
  const lng = Number(found[3]) * (/w/i.test(found[4] ?? "") ? -1 : 1);
  return isPoint(lat, lng) ? { lat, lng } : undefined;
}

/** What an agent is given about the map, and how it can answer with a new order. */
export function wordsFor(plan: Plan, chosen: ReadonlySet<string>): { label: string; text: string } {
  const some = plan.places.filter((one) => !chosen.size || chosen.has(one.id));
  const line = (one: Place) => `${one.id} | ${one.name} | ${round(one.lat)}, ${round(one.lng)}`;
  const stops = plan.order.map((id) => placeOf(plan, id)).filter((one) => some.includes(one));
  const aside = some.filter((one) => !stops.includes(one));
  const total = totalOf(plan);
  return {
    label: chosen.size ? `${some.length} chosen ${some.length === 1 ? "place" : "places"}` : `${some.length} ${some.length === 1 ? "place" : "places"} and the order`,
    text: some.length ? [
      "Places on a map, as id | name | latitude, longitude.",
      ...(stops.length ? ["Stops in their order now:", ...stops.map(line)] : []),
      ...(aside.length ? ["Not on the route:", ...aside.map(line)] : []),
      ...(total && !chosen.size ? [`The route now: ${total}.`] : []),
      "To propose another order or new stops, end the answer with a code block marked geo-map that holds JSON:",
      '{"order": ["id or name of a new stop", "…"], "add": [{"name": "…", "lat": 0, "lng": 0}], "why": "one sentence"}',
      "Leave out add when nothing is new. It is shown as a preview, and the user decides.",
    ].join("\n") : "",
  };
}

export type Proposal = { plan: Plan; why: string; /** Of the names in it, those that are not on this map. */ unknown: string[] };
/** What an agent proposed, on top of the map as it is now. Nothing when it makes no sense. */
export function readProposal(plan: Plan, text: string): Proposal | undefined {
  let raw: { order?: unknown; add?: unknown; why?: unknown };
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!raw || !Array.isArray(raw.order)) return undefined;
  const added = (Array.isArray(raw.add) ? raw.add.slice(0, 50) : []).flatMap((one: Record<string, unknown>) => (one && isPoint(one.lat, one.lng) ? [{ id: newId(), name: String(one.name ?? "New stop").slice(0, 200), lat: one.lat as number, lng: one.lng as number, from: "proposed by an agent" }] : []));
  const unknown: string[] = [];
  const places = [...plan.places, ...added];
  const order = raw.order.flatMap((said) => {
    const found = places.find((one) => one.id === String(said)) ?? added.find((one) => one.name === String(said)) ?? plan.places.find((one) => one.name === String(said));
    if (!found) unknown.push(String(said));
    return found ? [found.id] : [];
  });
  if (order.length < 1) return undefined;
  return { plan: withOrder({ ...plan, places }, [...new Set(order)]), why: typeof raw.why === "string" ? raw.why.slice(0, 500) : "", unknown };
}
