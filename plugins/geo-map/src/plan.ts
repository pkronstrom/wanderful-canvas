import distance from "@turf/distance";

export type Place = { id: string; name: string; lat: number; lng: number; /** Where it is from, such as the search it was found with. */ from?: string; /** As it stands in the file, when it came from there. */ was?: Feature; /** The name it got here, because the file has none. */ unnamed?: string };
/** Directions from one stop to the next. Without a line, the provider found no way. */
export type Leg = { from: string; to: string; mode: string; by: string; km?: number; min?: number; line?: [number, number][] };
/** `rest`: what else is in the file. It is drawn and kept as it is. */
export type Plan = { places: Place[]; order: string[]; legs: Leg[]; rest: Feature[]; raw: Record<string, unknown> };
export type Feature = { type: "Feature"; id?: unknown; geometry: { type: string; coordinates?: unknown } | null; properties?: Record<string, unknown> | null };

export const newId = () => Math.random().toString(36).slice(2, 7).padEnd(5, "0");
export const isPoint = (lat: unknown, lng: unknown) => Number.isFinite(lat) && Number.isFinite(lng) && typeof lat === "number" && typeof lng === "number" && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
const round = (value: number) => Math.round(value * 1e6) / 1e6;

const isAmount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const isLeg = (leg: unknown): leg is Leg => !!leg && typeof leg === "object" && (["from", "to", "mode", "by"] as const).every((name) => typeof (leg as Leg)[name] === "string");
/** A line whose every point is a place on earth, or nothing. */
export function lineOf(points: unknown): [number, number][] | undefined {
  return Array.isArray(points) && points.length > 1 && points.every((one) => Array.isArray(one) && isPoint(one[1], one[0])) ? points.map(([lng, lat]) => [lng, lat]) : undefined;
}

/** Reads a GeoJSON file, ours or anybody's. Throws when it is none. */
export function readPlan(text: string): Plan {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (raw?.type === "Feature" || (raw && typeof raw.type === "string" && "coordinates" in raw)) return readPlan(JSON.stringify({ type: "FeatureCollection", features: [raw.type === "Feature" ? raw : { type: "Feature", geometry: raw, properties: {} }] }));
  if (raw?.type !== "FeatureCollection" || !Array.isArray(raw.features)) throw new Error("This is not GeoJSON.");
  const plan: Plan = { places: [], order: [], legs: [], rest: [], raw };
  const own = (one: Feature | null) => (typeof one?.id === "string" || typeof one?.id === "number" ? String(one.id) : undefined);
  // The same file gives the same ids each time: an agent may answer after it was opened again.
  const taken = new Set((raw.features as Feature[]).map(own));
  const ids = new Set<string>();
  const freeId = () => { let at = plan.places.length + 1; while (taken.has(`p${at}`) || ids.has(`p${at}`)) at++; return `p${at}`; };
  for (const one of raw.features as Feature[]) {
    const [lng, lat] = one?.geometry?.type === "Point" && Array.isArray(one.geometry.coordinates) ? one.geometry.coordinates : [];
    const { name, title, from, leg } = (one?.properties ?? {}) as Record<string, unknown>;
    if (isPoint(lat, lng)) {
      let id = own(one) ?? freeId();
      if (ids.has(id)) id = freeId();
      ids.add(id);
      const unnamed = `Place ${plan.places.length + 1}`;
      plan.places.push({ id, name: String(name ?? title ?? unnamed).slice(0, 200), lat, lng, from: typeof from === "string" ? from : undefined, was: one, unnamed: name === undefined && title === undefined ? unnamed : undefined });
    } else if (raw.wanderful && isLeg(leg)) {
      const line = one.geometry?.type === "LineString" ? lineOf(one.geometry.coordinates) : undefined;
      const known = line && isAmount(leg.km) && isAmount(leg.min);
      plan.legs.push({ from: leg.from, to: leg.to, mode: leg.mode, by: leg.by, ...(known ? { km: leg.km, min: leg.min, line } : {}) });
    } else if (one) plan.rest.push(one);
  }
  const order = (raw.wanderful as { order?: unknown } | undefined)?.order;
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
/** With a comma for each thousand. By hand, because the sealed process that reads files for agents has no words of any language. */
export const grouped = (value: number) => String(Math.round(value)).replace(/\B(?=(\d{3})+$)/g, ",");
export const kmText = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 2 : 1)} km`);
export const timeText = (seconds: number) => { const min = Math.round(seconds / 60); return min < 60 ? `${min}min` : `${Math.floor(min / 60)}h ${min % 60}min`; };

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
  const all = (what: "mode" | "by") => [...new Set(known.map(({ leg }) => leg![what]))].join(" and ");
  const missing = steps.length - known.length;
  return `${km}, ${timeText(60 * known.reduce((sum, { leg }) => sum + leg!.min!, 0))} by ${all("mode")}, from ${all("by")}${missing ? `. ${missing} of ${steps.length} legs have no directions and are left out` : ""}`;
}

/** Directions of these services are made from OpenStreetMap, which asks to be named wherever they are shown. */
const FROM_OSM = new Set(["routing.openstreetmap.de"]);
export const OSM = "© OpenStreetMap contributors";
/** Who has to be named for the directions that are drawn. The name of a service comes from the file, so it is only looked up, never shown here. */
export const creditOf = (plan: Plan): string => (stepsOf(plan).some(({ leg }) => leg?.line && FROM_OSM.has(leg.by)) ? OSM : "");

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

/** The file, with its summary first, so that it can also be read without this plugin. What we did not make stays as it was. */
export function writePlan(plan: Plan): string {
  const { wanderful: _, features: old, type: __, ...others } = plan.raw;
  const spot = (one: Place) => `${one.name} (${round(one.lat)}, ${round(one.lng)})`;
  const aside = plan.places.filter((one) => !plan.order.includes(one.id));
  const point = ({ id, name, lat, lng, from, was, unnamed }: Place): Feature => {
    if (!was) return { type: "Feature", id, geometry: { type: "Point", coordinates: [round(lng), round(lat)] }, properties: { name, ...(from ? { from } : {}) } };
    const had = was.properties?.name ?? was.properties?.title;
    const same = unnamed !== undefined ? name === unnamed : String(had).slice(0, 200) === name;
    return { ...was, ...(String(was.id) === id ? {} : { id }), ...(same ? {} : { properties: { ...was.properties, name } }) };
  };
  // In the order of the file, and what is new at the end.
  const place = new Map((old as Feature[]).map((one, at) => [one, at]));
  const features = [
    ...plan.places.map((one) => ({ at: (one.was && place.get(one.was)) ?? Infinity, feature: point(one) })),
    ...plan.rest.map((feature) => ({ at: place.get(feature) ?? Infinity, feature })),
  ].sort((a, b) => (a.at === b.at ? 0 : a.at - b.at)).map(({ feature }) => feature);
  const legs = plan.legs.map(({ line, ...leg }) => ({ type: "Feature", geometry: line ? { type: "LineString", coordinates: line } : null, properties: { leg } }));
  const head = JSON.stringify({
    type: "FeatureCollection",
    wanderful: {
      summary: [...plan.order.map((id, at) => `${at + 1}. ${spot(placeOf(plan, id))}`), ...(aside.length ? [`Not on the route: ${aside.map(spot).join("; ")}`] : []), ...(plan.order.length > 1 ? [`Route: ${totalOf(plan)}`] : [])],
      order: plan.order,
    },
    ...others,
  }, null, 2);
  // One line for each feature: a line of a thousand points would fill the file with line ends otherwise.
  return `${head.slice(0, -2)},\n  "features": [${[...features, ...legs].map((one) => `\n    ${JSON.stringify(one)}`).join(",")}\n  ]\n}\n`;
}

/** Coordinates as people paste them: "60.1675, 24.9525", also with N, S, E and W. */
export function readSpot(text: string): { lat: number; lng: number } | undefined {
  const found = /^\s*\(?\s*([-+]?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*([-+]?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*\)?\s*$/i.exec(text);
  if (!found) return undefined;
  // "-33.9 S" is south too.
  const lat = /s/i.test(found[2] ?? "") ? -Math.abs(Number(found[1])) : Number(found[1]);
  const lng = /w/i.test(found[4] ?? "") ? -Math.abs(Number(found[3])) : Number(found[3]);
  return isPoint(lat, lng) ? { lat, lng } : undefined;
}

export type Hit = { name: string; whole: string; lat: number; lng: number; kind: string };
/** What a search answered, without what is no place on earth. */
export const hitsOf = (json: unknown): Hit[] =>
  (Array.isArray(json) ? json : []).flatMap((one: Record<string, unknown> | null) => {
    if (!one || typeof one !== "object") return [];
    const [lat, lng, whole] = [parseFloat(String(one.lat)), parseFloat(String(one.lon ?? one.lng)), String(one.display_name ?? one.name ?? "")];
    const name = String(one.name || whole.split(",")[0]);
    return isPoint(lat, lng) && name ? [{ name, whole, lat, lng, kind: String(one.type ?? "").replaceAll("_", " ") }] : [];
  });
/** The first way that a directions service answered. */
export function wayOf(json: unknown): Required<Pick<Leg, "km" | "min" | "line">> | undefined {
  const way = (json as { routes?: { distance?: unknown; duration?: unknown; geometry?: { coordinates?: unknown } }[] } | null)?.routes?.[0];
  const line = lineOf(way?.geometry?.coordinates);
  return way && line && isAmount(way.distance) && isAmount(way.duration) ? { km: way.distance / 1000, min: way.duration / 60, line } : undefined;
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
/** What an agent proposed, on top of the map as it is now. Nothing when it makes no sense. `from`: its answer, so that the same places are added only once. */
export function readProposal(plan: Plan, text: string, from: string = newId()): Proposal | undefined {
  let raw: { order?: unknown; add?: unknown; why?: unknown };
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!raw || !Array.isArray(raw.order)) return undefined;
  const added = (Array.isArray(raw.add) ? raw.add.slice(0, 50) : []).flatMap((one: Record<string, unknown>, at) => (one && isPoint(one.lat, one.lng) ? [{ id: `${from.slice(0, 8)}-${at + 1}`, name: String(one.name ?? "New stop").slice(0, 200), lat: one.lat as number, lng: one.lng as number, from: "proposed by an agent" }] : []));
  const unknown: string[] = [];
  const places = [...plan.places, ...added.filter((one) => !plan.places.some((it) => it.id === one.id))];
  const order = raw.order.flatMap((said) => {
    const found = places.find((one) => one.id === String(said)) ?? added.find((one) => one.name === String(said)) ?? plan.places.find((one) => one.name === String(said));
    if (!found) unknown.push(String(said));
    return found ? [found.id] : [];
  });
  if (order.length < 1) return undefined;
  return { plan: withOrder({ ...plan, places }, [...new Set(order)]), why: typeof raw.why === "string" ? raw.why.slice(0, 500) : "", unknown };
}
