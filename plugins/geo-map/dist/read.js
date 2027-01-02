// @bun
// node_modules/@turf/helpers/dist/esm/index.js
var earthRadius = 6371008.8;
var factors = {
  centimeters: earthRadius * 100,
  centimetres: earthRadius * 100,
  cm: earthRadius * 100,
  degrees: 360 / (2 * Math.PI),
  deg: 360 / (2 * Math.PI),
  feet: earthRadius * 3.28084,
  ft: earthRadius * 3.28084,
  inches: earthRadius * 39.37,
  in: earthRadius * 39.37,
  kilometers: earthRadius / 1000,
  kilometres: earthRadius / 1000,
  km: earthRadius / 1000,
  meters: earthRadius,
  metres: earthRadius,
  m: earthRadius,
  miles: earthRadius / 1609.344,
  mi: earthRadius / 1609.344,
  millimeters: earthRadius * 1000,
  millimetres: earthRadius * 1000,
  mm: earthRadius * 1000,
  nauticalmiles: earthRadius / 1852,
  nmi: earthRadius / 1852,
  radians: 1,
  rad: 1,
  yards: earthRadius * 1.0936,
  yd: earthRadius * 1.0936
};
function radiansToLength(radians, units = "kilometers") {
  const factor = factors[units];
  if (!factor) {
    throw new Error(units + " units is invalid");
  }
  return radians * factor;
}
function degreesToRadians(degrees) {
  const normalisedDegrees = degrees % 360;
  return normalisedDegrees * Math.PI / 180;
}

// node_modules/@turf/invariant/dist/esm/index.js
function getCoord(coord) {
  if (!coord) {
    throw new Error("coord is required");
  }
  if (!Array.isArray(coord)) {
    if (coord.type === "Feature" && coord.geometry !== null && coord.geometry.type === "Point") {
      return [...coord.geometry.coordinates];
    }
    if (coord.type === "Point") {
      return [...coord.coordinates];
    }
  }
  if (Array.isArray(coord) && coord.length >= 2 && !Array.isArray(coord[0]) && !Array.isArray(coord[1])) {
    return [...coord];
  }
  throw new Error("coord must be GeoJSON Point or an Array of numbers");
}

// node_modules/@turf/distance/dist/esm/index.js
function distance(from, to, options = {}) {
  var coordinates1 = getCoord(from);
  var coordinates2 = getCoord(to);
  var dLat = degreesToRadians(coordinates2[1] - coordinates1[1]);
  var dLon = degreesToRadians(coordinates2[0] - coordinates1[0]);
  var lat1 = degreesToRadians(coordinates1[1]);
  var lat2 = degreesToRadians(coordinates2[1]);
  var a = Math.pow(Math.sin(dLat / 2), 2) + Math.pow(Math.sin(dLon / 2), 2) * Math.cos(lat1) * Math.cos(lat2);
  return radiansToLength(2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)), options.units);
}
var index_default = distance;

// src/plan.ts
var isPoint = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && typeof lat === "number" && typeof lng === "number" && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
var isAmount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
var isLeg = (leg) => !!leg && typeof leg === "object" && ["from", "to", "mode", "by"].every((name) => typeof leg[name] === "string");
function lineOf(points) {
  return Array.isArray(points) && points.length > 1 && points.every((one) => Array.isArray(one) && isPoint(one[1], one[0])) ? points.map(([lng, lat]) => [lng, lat]) : undefined;
}
function readPlan(text) {
  const raw = JSON.parse(text);
  if (raw?.type === "Feature" || raw && typeof raw.type === "string" && "coordinates" in raw)
    return readPlan(JSON.stringify({ type: "FeatureCollection", features: [raw.type === "Feature" ? raw : { type: "Feature", geometry: raw, properties: {} }] }));
  if (raw?.type !== "FeatureCollection" || !Array.isArray(raw.features))
    throw new Error("This is not GeoJSON.");
  const plan = { places: [], order: [], legs: [], rest: [], raw };
  const own = (one) => typeof one?.id === "string" || typeof one?.id === "number" ? String(one.id) : undefined;
  const taken = new Set(raw.features.map(own));
  const ids = new Set;
  const freeId = () => {
    let at = plan.places.length + 1;
    while (taken.has(`p${at}`) || ids.has(`p${at}`))
      at++;
    return `p${at}`;
  };
  for (const one of raw.features) {
    const [lng, lat] = one?.geometry?.type === "Point" && Array.isArray(one.geometry.coordinates) ? one.geometry.coordinates : [];
    const { name, title, from, leg } = one?.properties ?? {};
    if (isPoint(lat, lng)) {
      let id = own(one) ?? freeId();
      if (ids.has(id))
        id = freeId();
      ids.add(id);
      const unnamed = `Place ${plan.places.length + 1}`;
      plan.places.push({ id, name: String(name ?? title ?? unnamed).slice(0, 200), lat, lng, from: typeof from === "string" ? from : undefined, was: one, unnamed: name === undefined && title === undefined ? unnamed : undefined });
    } else if (raw.wanderful && isLeg(leg)) {
      const line = one.geometry?.type === "LineString" ? lineOf(one.geometry.coordinates) : undefined;
      const known = line && isAmount(leg.km) && isAmount(leg.min);
      plan.legs.push({ from: leg.from, to: leg.to, mode: leg.mode, by: leg.by, ...known ? { km: leg.km, min: leg.min, line } : {} });
    } else if (one)
      plan.rest.push(one);
  }
  const order = raw.wanderful?.order;
  plan.order = Array.isArray(order) ? [...new Set(order.map(String))].filter((id) => ids.has(id)) : [];
  return tidy(plan);
}
var tidy = (plan) => {
  const pairs = new Set(plan.order.slice(1).map((to, at) => `${plan.order[at]} ${to}`));
  return { ...plan, legs: plan.legs.filter((leg) => pairs.has(`${leg.from} ${leg.to}`)) };
};
var placeOf = (plan, id) => plan.places.find((one) => one.id === id);
var straight = (a, b) => index_default([a.lng, a.lat], [b.lng, b.lat], { units: "kilometers" });
var kmText = (km) => km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 2 : 1)} km`;
var timeText = (seconds) => {
  const min = Math.round(seconds / 60);
  return min < 60 ? `${min}min` : `${Math.floor(min / 60)}h ${min % 60}min`;
};
var stepsOf = (plan) => plan.order.slice(1).map((id, at) => {
  const [from, to] = [placeOf(plan, plan.order[at]), placeOf(plan, id)];
  return { from, to, straight: straight(from, to), leg: plan.legs.find((leg) => leg.from === from.id && leg.to === to.id) };
});
function totalOf(plan) {
  const steps = stepsOf(plan);
  if (!steps.length)
    return "";
  const known = steps.filter(({ leg }) => leg?.line);
  if (!known.length)
    return `${kmText(steps.reduce((sum, step) => sum + step.straight, 0))} in straight lines`;
  const km = kmText(known.reduce((sum, { leg }) => sum + leg.km, 0));
  const all = (what) => [...new Set(known.map(({ leg }) => leg[what]))].join(" and ");
  const missing = steps.length - known.length;
  return `${km}, ${timeText(60 * known.reduce((sum, { leg }) => sum + leg.min, 0))} by ${all("mode")}, from ${all("by")}${missing ? `. ${missing} of ${steps.length} legs have no directions and are left out` : ""}`;
}
var FROM_OSM = new Set(["routing.openstreetmap.de"]);

// src/gpx.ts
function scan(text, tags) {
  const after = (end, from) => {
    const at2 = text.indexOf(end, from);
    return at2 < 0 ? -1 : at2 + end.length;
  };
  let at = 0;
  while (at >= 0) {
    const start = text.indexOf("<", at);
    if (start < 0)
      return false;
    if (start > at)
      tags.words(plain(text.slice(at, start)));
    if (text.startsWith("<!--", start))
      at = after("-->", start + 4);
    else if (text.startsWith("<?", start))
      at = after("?>", start + 2);
    else if (text.startsWith("<![CDATA[", start)) {
      at = after("]]>", start + 9);
      if (at >= 0)
        tags.words(text.slice(start + 9, at - 3));
    } else if (text.startsWith("<!", start)) {
      at = after(">", start);
      const list = at < 0 ? -1 : text.slice(start, at).indexOf("[");
      if (list >= 0)
        at = after("]", start + list);
      if (list >= 0 && at >= 0)
        at = after(">", at);
    } else
      at = tag(text, start + 1, tags);
  }
  return true;
}
function tag(text, start, { open, close }) {
  const values = Object.create(null);
  let [from, at] = [start, start];
  for (;at < text.length; at++) {
    const sign = text[at];
    if (sign === ">")
      break;
    if (sign !== '"' && sign !== "'")
      continue;
    const end = text.indexOf(sign, at + 1);
    if (end < 0)
      return -1;
    const before = text.slice(from, at).trimEnd();
    if (before.endsWith("="))
      values[before.slice(0, -1).trimEnd().split(/\s/).at(-1)] = text.slice(at + 1, end);
    at = end;
    from = end + 1;
  }
  if (at >= text.length)
    return -1;
  const ends = text[start] === "/";
  const whole = /^[^\s/>]*/.exec(text.slice(ends ? start + 1 : start, Math.min(at, start + 100)))[0];
  const name = whole.slice(whole.indexOf(":") + 1);
  if (ends)
    close(name);
  else {
    open(name, values);
    if (text[at - 1] === "/")
      close(name);
  }
  return at + 1;
}
var SIGNS = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
var plain = (text) => !text.includes("&") ? text : text.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d{1,7})|#x([\da-f]{1,6}));/gi, (all, name, ten, hex) => {
  if (name)
    return SIGNS[name.toLowerCase()];
  const code = ten ? Number(ten) : parseInt(hex, 16);
  return code > 0 && code <= 1114111 ? String.fromCodePoint(code) : all;
});
var amount = (text) => text.trim() ? Number(text) : NaN;
var heightOf = (text) => {
  const ele = amount(text);
  return ele > -1000 && ele < 20000 ? ele : undefined;
};
var timeOf = (text) => {
  const said = text.trim();
  const ms = Date.parse(/T[^Z+-]*$/i.test(said) ? `${said}Z` : said);
  return Number.isFinite(ms) ? ms / 1000 : undefined;
};
var oneLine = (text) => text.slice(0, 1000).replace(/\s+/g, " ").trim().slice(0, 200);
function readGpx(text) {
  const made = { lines: [], marks: [], skipped: 0, cut: false };
  const inside = [];
  let begun = false;
  let hidden = 0;
  let line;
  let point;
  let words = "";
  const start = (kind) => made.lines.push(line = { kind, name: "", parts: kind === "route" ? [[]] : [] });
  const place = (values) => {
    const [lat, lng] = [amount(values.lat ?? ""), amount(values.lon ?? "")];
    if (!isPoint(lat, lng))
      return void made.skipped++;
    point = { lat, lng };
    return point;
  };
  const finish = (name) => {
    const holder = inside.at(-2);
    if (point && (holder === "trkpt" || holder === "rtept" || holder === "wpt")) {
      if (name === "ele")
        point.ele = heightOf(words);
      else if (name === "time")
        point.time = timeOf(words);
      else if (name === "name" && holder === "wpt")
        point.name = oneLine(words);
    } else if (name === "name" && line && (holder === "trk" || holder === "rte"))
      line.name = oneLine(words);
    if (name === "wpt" && point)
      made.marks.push({ name: point.name || `Place ${made.marks.length + 1}`, lat: point.lat, lng: point.lng, ele: point.ele });
    if (name === "trkpt" || name === "rtept" || name === "wpt")
      point = undefined;
    if (name === "trk" || name === "rte")
      line = undefined;
  };
  made.cut = scan(text, {
    open(name, values) {
      if (!begun && name !== "gpx")
        throw new Error("This is not GPX.");
      begun = true;
      if (inside.length > 50)
        throw new Error("This is nested too deep to be GPX.");
      inside.push(name);
      words = "";
      if (name === "extensions" && !hidden)
        hidden = inside.length;
      if (hidden)
        return;
      if (name === "trk")
        start("track");
      else if (name === "rte")
        start("route");
      else if (name === "trkseg")
        line?.parts.push([]);
      else if (name === "wpt")
        place(values);
      else if ((name === "trkpt" || name === "rtept") && line) {
        const one = place(values);
        if (!line.parts.length)
          line.parts.push([]);
        if (one)
          line.parts.at(-1).push(one);
      }
    },
    close(name) {
      const depth = inside.lastIndexOf(name);
      if (depth < 0)
        return;
      inside.length = depth + 1;
      if (inside.length < hidden)
        hidden = 0;
      if (!hidden)
        finish(name);
      inside.pop();
      if (inside.length < hidden)
        hidden = 0;
      words = "";
    },
    words(text2) {
      if (!hidden && inside.length > 1 && words.length < 1000)
        words += text2;
    }
  }) || inside.length > 0;
  if (!begun)
    throw new Error("This is not GPX.");
  made.lines = made.lines.map((one) => ({ ...one, parts: one.parts.filter((part) => part.length) })).filter((one) => one.parts.length);
  const count = { track: 0, route: 0 };
  for (const one of made.lines)
    one.name ||= `${one.kind === "track" ? "Track" : "Route"} ${++count[one.kind]}`;
  return made;
}
var NEAR = 0.03;
var FAR = 0.15;
var BESIDE = 2;
var SWING = 5;
var SAME = 0.1;
function smooth(heights) {
  const sums = [0];
  for (const { ele } of heights)
    sums.push(sums.at(-1) + ele);
  let [from, to] = [0, 0];
  const belongs = (one, at) => {
    const far = Math.abs(heights[one].km - heights[at].km);
    return far <= NEAR || far <= FAR && Math.abs(one - at) <= BESIDE;
  };
  return heights.map((one, at) => {
    while (!belongs(from, at))
      from++;
    to = Math.max(to, at);
    while (to + 1 < heights.length && belongs(to + 1, at))
      to++;
    return { ...one, ele: (sums[to + 1] - sums[from]) / (to + 1 - from) };
  });
}
function climbOf(heights) {
  let [up, down, way] = [0, 0, 0];
  let [low, high] = [heights[0]?.ele ?? 0, heights[0]?.ele ?? 0];
  for (const { ele } of heights) {
    if (way >= 0 && ele > high)
      high = ele;
    if (way <= 0 && ele < low)
      low = ele;
    if (way >= 0 && high - ele >= SWING) {
      if (way)
        up += high - low;
      [way, low] = [-1, ele];
    } else if (way <= 0 && ele - low >= SWING) {
      if (way)
        down += high - low;
      [way, high] = [1, ele];
    }
  }
  if (way > 0)
    up += high - low;
  if (way < 0)
    down += high - low;
  return { up, down };
}
var REST = 0.25;
var AROUND = 10;
function movingIn(points) {
  const timed = points.filter((one) => one.time !== undefined);
  let [moving, from, to] = [0, 0, 0];
  for (let at = 1;at < timed.length; at++) {
    const [before, now] = [timed[at - 1].time, timed[at].time];
    while (from < at - 1 && timed[from].time < before - AROUND)
      from++;
    to = Math.max(to, at);
    while (to + 1 < timed.length && timed[to + 1].time <= now + AROUND)
      to++;
    const took = timed[to].time - timed[from].time;
    if (now > before && took > 0 && straight(timed[from], timed[to]) * 1000 / took >= REST)
      moving += now - before;
  }
  return moving;
}
function timeIn(line) {
  const times = line.parts.flatMap((part) => part.flatMap(({ time }) => time ?? []));
  const took = times.at(-1) - times[0];
  return took > 0 ? took : undefined;
}
function measure(lines) {
  let [km, moving] = [0, 0];
  const raw = [];
  for (const line of lines) {
    let end;
    for (const part of line.parts) {
      if (!end || straight(end, part[0]) > SAME)
        raw.push([]);
      let last;
      for (const one of part) {
        if (last)
          km += straight(last, one);
        last = one;
        if (one.ele !== undefined)
          raw.at(-1).push({ ...one, ele: one.ele, km });
      }
      end = last;
      moving += movingIn(part);
    }
  }
  const heights = raw.filter((one) => one.length > 1).map(smooth);
  const climb = heights.reduce((sum, one) => {
    const { up, down } = climbOf(one);
    let [high, low] = [sum?.high ?? -Infinity, sum?.low ?? Infinity];
    for (const { ele } of one)
      [high, low] = [Math.max(high, ele), Math.min(low, ele)];
    return { up: (sum?.up ?? 0) + up, down: (sum?.down ?? 0) + down, high, low };
  }, undefined);
  const times = lines.flatMap((one) => timeIn(one) ?? []);
  const time = times.length ? times.reduce((sum, one) => sum + one, 0) : undefined;
  return { km, heights, climb, time, moving: time && Math.min(time, moving) };
}
var metres = (ele) => `${Math.round(ele).toLocaleString("en")} m`;
var mainLines = ({ lines }) => {
  const tracks = lines.filter((one) => one.kind === "track");
  return tracks.length ? tracks : lines;
};
var countText = (count, one) => `${count.toLocaleString("en")} ${one}${count === 1 ? "" : "s"}`;
function sumOf({ km, climb }, gpx) {
  return [...gpx.lines.length ? [kmText(km)] : [], ...climb ? [`${metres(climb.up)} up`, `${metres(climb.down)} down`] : [], ...gpx.lines.length ? [] : [countText(gpx.marks.length, "place")], ...gpx.cut ? ["ends in the middle"] : []].join(" \xB7 ");
}

// src/read.ts
var MOST = 300;
var plain2 = (text) => text.replace(/\s+/g, " ").trim().replace(/([\\`*_[\]<>#|~])/g, "\\$1");
var count = (many, one) => `${many.toLocaleString("en")} ${one}${many === 1 ? "" : "s"}`;
var list = (all, mark) => [...all.slice(0, MOST).map((one, at) => `${mark(at)} ${one}`), ...all.length > MOST ? [`
${all.length - MOST} more.`] : []].join(`
`);
var bullets = (all) => list(all, () => "-");
var section = (title, words) => words ? `## ${title}

${words}` : "";
function wordsOfPlan(plan, title) {
  const steps = stepsOf(plan);
  const way = (at) => {
    const step = steps[at];
    return !step ? "" : step.leg?.line ? ` (${kmText(step.leg.km)}, ${timeText(60 * step.leg.min)} ${plain2(step.leg.mode)} to the next)` : ` (${kmText(step.straight)} in a straight line to the next)`;
  };
  const aside = plan.places.filter(({ id }) => !plan.order.includes(id));
  const total = totalOf(plan);
  const other = new Map;
  for (const one of plan.rest) {
    const kind = shapeOf(one);
    other.set(kind, (other.get(kind) ?? 0) + 1);
  }
  return [
    `# ${plain2(title)}`,
    plan.places.length || plan.rest.length ? `A map with ${[plan.order.length && count(plan.order.length, "stop"), aside.length && count(aside.length, plan.order.length ? "other place" : "place"), ...[...other].map(([kind, many]) => count(many, kind))].filter(Boolean).join(", ")}.${total ? ` The route: ${plain2(total)}.` : ""}` : "An empty map.",
    section("Stops in their order", list(plan.order.map((id, at) => `${plain2(placeOf(plan, id).name)}${way(at)}`), (at) => `${at + 1}.`)),
    section(plan.order.length ? "Not on the route" : "Places", bullets(aside.map((one) => plain2(one.name)))),
    section("Lines and areas", bullets(plan.rest.flatMap((one) => {
      const name = one.properties?.name ?? one.properties?.title;
      return typeof name === "string" && name.trim() ? [`${plain2(name.slice(0, 200))} (${shapeOf(one)})`] : [];
    })))
  ].filter(Boolean).join(`

`);
}
var shapeOf = ({ geometry }) => /Line/.test(geometry?.type ?? "") ? "line" : /Polygon/.test(geometry?.type ?? "") ? "area" : "other shape";
function wordsOfGpx(text, title) {
  const gpx = readGpx(text);
  const main = mainLines(gpx);
  const about = (lines) => {
    const made = measure(lines);
    return [sumOf(made, gpx), made.time && `${timeText(made.time)} from start to end`, made.moving && `${timeText(made.moving)} moving`, made.climb && `between ${Math.round(made.climb.low)} and ${Math.round(made.climb.high)} m above the sea`].filter(Boolean).join(", ");
  };
  const began = main.flatMap(({ parts }) => parts.flat()).find((one) => one.time !== undefined)?.time;
  return [
    `# ${plain2(title)}`,
    main.length ? `${began === undefined ? "" : `Recorded on ${new Date(began * 1000).toISOString().slice(0, 10)}. `}${about(main)}.${gpx.cut ? " The file ends in the middle." : ""}` : gpx.marks.length ? "Places without a way between them." : "There is no way and no place in it.",
    main.length > 1 ? section("Tracks and routes", bullets(main.map((one) => `${plain2(one.name)}: ${about([one])}`))) : main[0] && !/^(Track|Route) 1$/.test(main[0].name) ? `Its name: ${plain2(main[0].name)}.` : "",
    section("Places", bullets(gpx.marks.map((one) => plain2(one.name))))
  ].filter(Boolean).join(`

`);
}
var read_default = ({ name, bytes }) => {
  const text = new TextDecoder().decode(bytes);
  const title = name.replace(/\.[^.]+$/, "");
  return { text: /\.gpx$/i.test(name) ? wordsOfGpx(text, title) : wordsOfPlan(readPlan(text), title) };
};
export {
  wordsOfPlan,
  wordsOfGpx,
  read_default as default
};
