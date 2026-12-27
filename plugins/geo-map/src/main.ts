import L from "leaflet";
import type { Heard, Init } from "../../../src/plugin-api.ts";
import { answered, ask, dress, el, keep, mapOn, say, talkThrough } from "./frame.ts";
import { creditOf, hitsOf, isPoint, kmText, newId, type Place, placeOf, type Plan, type Proposal, readPlan, readProposal, readSpot, stepsOf, suggest, timeText, totalOf, wayOf, withOrder, without, withPlace, wordsFor, writePlan } from "./plan.ts";
import { startTrack } from "./track.ts";

let begun = false;
addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.type !== "init" || begun) return;
  begun = true;
  const port = event.ports[0]!;
  talkThrough(port);
  const init = event.data as Init;
  dress(init);
  const card = init.title.toLowerCase().endsWith(".gpx") ? startTrack(init) : start(init);
  port.onmessage = ({ data }: MessageEvent<Heard>) => {
    if (data.type === "answer") answered(data.id, data.answer, data.error);
    else if (data.type === "data") card.data(data.text, data.rev);
    else if (data.type === "proposal") card.propose(data.proposal);
  };
});
parent.postMessage("ready", "*");

function start(init: Init) {
  const { large, text, view, may, look: style, proposal: given } = init;
  let { rev } = init;
  let plan: Plan | undefined;
  let problem = "";
  /** What there was before each change. */
  const undone: Plan[] = [];
  /** What was taken back. */
  const redone: Plan[] = [];
  let chosen = new Set<string>();
  let proposal: (Proposal & { id: string; text: string }) | undefined;

  // ---- the map
  const paper = el("div", { id: "map" });
  const side = el("aside", { ariaLabel: "Places and route" });
  document.body.append(paper, ...(large ? [side] : [el("p", { id: "sum" })]));
  const map = mapOn(paper, init);
  const drawn = L.layerGroup().addTo(map);
  /** What else is in the file. One that is broken is left out, and stays in the file. */
  const foreign = () =>
    (plan?.rest ?? []).flatMap((one) => {
      try {
        const color = style.colours.mut || "#667";
        const made = L.geoJSON(one as never, { style: { color, weight: 2 }, pointToLayer: (_, at) => L.circleMarker(at, { radius: 4, color }) });
        made.getBounds();
        return [made];
      } catch {
        return [];
      }
    });
  const fit = () => {
    const spots = (proposal?.plan ?? plan)?.places.map(({ lat, lng }) => [lat, lng] as [number, number]) ?? [];
    const all = L.latLngBounds(spots);
    for (const one of foreign()) if (one.getBounds().isValid()) all.extend(one.getBounds());
    if (all.isValid()) map.fitBounds(all, { padding: large ? [50, 50] : [24, 24], maxZoom: 15, animate: false });
    else map.setView([50, 15], large ? 4 : 3, { animate: false });
  };
  let credit = "";
  const draw = () => {
    drawn.clearLayers();
    // Leaflet counts them, and names one only once when the map pictures are from there too.
    if (credit) map.attributionControl?.removeAttribution(credit);
    credit = "";
    if (!plan) return;
    const colour = (name: string) => style.colours[name] || "#1d4f80";
    const shown = proposal?.plan ?? plan;
    credit = creditOf(shown);
    if (credit) map.attributionControl?.addAttribution(credit);
    for (const one of foreign()) one.addTo(drawn);
    for (const { from, to, leg } of stepsOf(shown)) {
      const line = leg?.line?.map(([lng, lat]) => [lat, lng] as [number, number]);
      L.polyline(line ?? [[from.lat, from.lng], [to.lat, to.lng]], { color: colour(proposal ? "mag" : "deep"), weight: line ? 4 : 2, dashArray: line ? undefined : "6 6", interactive: false }).addTo(drawn);
    }
    for (const one of shown.places) {
      const at = shown.order.indexOf(one.id);
      // A round trip begins and ends in one place, and one pin would hide the other.
      const stops = shown.places.filter((other) => other.lat === one.lat && other.lng === one.lng).map((other) => shown.order.indexOf(other.id) + 1).filter(Boolean).sort((a, b) => a - b);
      const icon = L.divIcon({ className: `pin ${at < 0 ? "aside" : ""} ${chosen.has(one.id) ? "chosen" : ""} ${proposal ? "maybe" : ""}`, html: el("span", {}, at < 0 ? "" : stops.slice(0, 3).join("/")), iconSize: [stops.length > 1 && at >= 0 ? 36 : 24, 24] });
      const pin = L.marker([one.lat, one.lng], { icon, interactive: large, keyboard: false }).addTo(drawn);
      if (large) pin.bindTooltip(el("span", {}, one.name), { direction: "top", offset: [0, -12] }).on("click", () => choose(one.id));
    }
  };

  // ---- what changes it
  const show = () => {
    draw();
    if (large) panel();
    else document.getElementById("sum")!.textContent = problem || (plan ? [`${plan.places.length} ${plan.places.length === 1 ? "place" : "places"}`, totalOf(plan), credit].filter(Boolean).join(" · ") : "");
    const words = plan && wordsFor(plan, chosen);
    if (large) say({ type: "selection", label: words?.label ?? "", text: words?.text ?? "" });
  };
  const change = (next: Plan) => {
    if (plan) undone.push(plan);
    if (undone.length > 100) undone.shift();
    redone.length = 0;
    plan = next;
    save();
  };
  const undo = (from: Plan[], to: Plan[]) => {
    if (!plan || proposal || !from.length) return;
    to.push(plan);
    plan = from.pop()!;
    save();
  };
  // Leaflet stops a press on the map from taking the keys, and then they go to the canvas behind.
  if (large) paper.addEventListener("pointerdown", () => window.focus(), true);
  /** The field that something was typed in. It takes back its own words first. A new place has the cursor in its name, where nothing was typed yet. */
  let typed: EventTarget | null = null;
  if (large) {
    window.addEventListener("input", (event) => { typed = event.target; });
    window.addEventListener("focusout", () => { typed = null; });
    window.addEventListener("keydown", (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "z" || event.target === typed) return;
      event.preventDefault();
      event.shiftKey ? undo(redone, undone) : undo(undone, redone);
    });
  }
  const save = () => {
    chosen = new Set([...chosen].filter((id) => plan!.places.some((one) => one.id === id)));
    say({ type: "save", text: writePlan(plan!), rev });
    show();
  };
  const choose = (id: string) => {
    chosen.has(id) ? chosen.delete(id) : chosen.add(id);
    show();
  };
  const go = (one: { lat: number; lng: number }) => map.setView([one.lat, one.lng], Math.max(map.getZoom(), 13));

  // ---- beside the map. The field keeps its words while the rest is drawn again.
  const field = el("input", { type: "search", placeholder: may.places ? "Find a place, or paste coordinates" : "Paste coordinates, such as 60.17, 24.94", ariaLabel: "Find a place or paste coordinates", autocomplete: "off" });
  const results = el("div", { id: "found", role: "status" });
  const body = el("div", { id: "body" });
  // No form: the sealed frame lets none be sent, not even to this script.
  const search = el("div", { className: "row ask" }, field, el("button", { onclick: () => void look() }, may.places ? "Search" : "Add"));
  field.onkeydown = (event) => { if (event.key === "Enter" && !event.isComposing) void look(); };
  side.append(search, results, body);
  let searching = 0;
  const look = async () => {
    const words = field.value.trim();
    if (!words || !plan) return;
    const spot = readSpot(words);
    if (spot) {
      change(withPlace(plan, { id: newId(), name: words, ...spot, from: "coordinates" }));
      go(spot);
      field.value = "";
      return results.replaceChildren();
    }
    if (words.startsWith("{")) {
      try {
        const more = readPlan(words);
        const taken = new Set(plan.places.map((one) => one.id));
        const fresh = more.places.map((one) => (taken.has(one.id) ? { ...one, id: newId() } : one));
        change({ ...plan, places: [...plan.places, ...fresh], rest: [...plan.rest, ...more.rest] });
        fit();
        field.value = "";
        return results.replaceChildren(fresh.length === 1 ? "1 place was added." : `${fresh.length} places were added.`);
      } catch {
        return results.replaceChildren("This is not GeoJSON.");
      }
    }
    if (!may.places) return results.replaceChildren("Searching by name is off. Allow it in Wanderful under Settings, Plugins. Coordinates and clicks on the map work without it.");
    const mine = ++searching;
    results.replaceChildren("Searching…");
    try {
      const { json } = await ask("places", { q: words });
      if (mine !== searching) return;
      const found = hitsOf(json);
      results.replaceChildren(...(found.length ? [el("p", {}, "Which one?"), ...found.map((one) => el("button", { className: "hit", onclick: () => {
        change(withPlace(plan!, { id: newId(), name: one.name, lat: one.lat, lng: one.lng, from: `search at ${may.places}` }));
        go(one);
        field.value = "";
        results.replaceChildren();
        field.focus();
      } }, el("b", {}, one.name), el("small", {}, [one.kind, one.whole].filter(Boolean).join(" · "))))] : ["Nothing was found with these words."]));
    } catch (error) {
      if (mine === searching) results.replaceChildren((error as Error).message);
    }
  };

  // A click makes a place, a double click only zooms.
  let click: ReturnType<typeof setTimeout> | undefined;
  if (large) {
    map.on("click", ({ latlng }) => {
      clearTimeout(click);
      click = setTimeout(() => {
        if (!plan || proposal) return;
        const at = latlng.wrap();
        const id = newId();
        change(withPlace(plan, { id, name: `Place ${plan.places.length + 1}`, lat: at.lat, lng: at.lng, from: "put on the map" }));
        const name = body.querySelector<HTMLInputElement>(`[data-id="${CSS.escape(id)}"] input[type=text]`);
        name?.focus();
        name?.select();
      }, 280);
    });
    map.on("dblclick", () => clearTimeout(click));
  }

  let mode = "foot";
  let directing = "";
  const direct = async () => {
    const steps = stepsOf(plan!).filter(({ leg }) => !leg?.line || leg.mode !== mode);
    const by = mode;
    const got: Plan["legs"] = [];
    let [failed, why] = [0, ""];
    for (const [at, { from, to, leg: had }] of steps.entries()) {
      directing = `Asking for leg ${at + 1} of ${steps.length}…`;
      panel();
      const leg = { from: from.id, to: to.id, mode: by, by: may.route! };
      try {
        const { json } = await ask("route", { mode: by, vehicle: by === "driving" ? "car" : by, from: `${from.lng},${from.lat}`, to: `${to.lng},${to.lat}` });
        const way = wayOf(json);
        if (!way) throw new Error("no way was found");
        got.push({ ...leg, ...way });
      } catch (error) {
        failed++;
        why = (error as Error).message;
        // Directions for another way to travel are better than none.
        if (!had?.line) got.push(leg);
      }
    }
    directing = failed ? `${failed} of ${steps.length} legs have no new directions: ${why}` : "";
    // The user may have changed the order meanwhile, or somebody else the file.
    if (!plan || !got.length) return show();
    change(withOrder({ ...plan, legs: [...plan.legs.filter((one) => !got.some((it) => it.from === one.from && it.to === one.to)), ...got] }, plan.order));
  };

  let dragged = "";
  const move = (id: string, to: number) => {
    const order = plan!.order.filter((one) => one !== id);
    order.splice(Math.max(0, Math.min(order.length, to)), 0, id);
    change(withOrder(plan!, order));
  };
  const row = (one: Place, at: number) => {
    const name = el("input", { type: "text", value: one.name, ariaLabel: "Name of this place", maxLength: 200, onchange: () => change({ ...plan!, places: plan!.places.map((it) => (it.id === one.id ? { ...it, name: name.value.trim() || it.name } : it)) }), onkeydown: (event: KeyboardEvent) => { if (event.key === "Enter") name.blur(); } });
    const small = (label: string, sign: string, run: () => void, off = false) => el("button", { className: "sm", ariaLabel: `${label}: ${one.name}`, title: label, disabled: off, onclick: () => { run(); body.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(one.id)}"] [title="${label}"]`)?.focus(); } }, sign);
    const last = plan!.order.length - 1;
    const line = el("li", { className: chosen.has(one.id) ? "chosen" : "", draggable: at >= 0 },
      el("input", { type: "checkbox", checked: chosen.has(one.id), ariaLabel: `Choose ${one.name} for a question`, title: "Choose for a question to an agent", onchange: () => choose(one.id) }),
      el("button", { className: "num", title: "Show on the map", ariaLabel: `Show ${one.name} on the map`, onclick: () => go(one) }, at < 0 ? "•" : String(at + 1)), name,
      ...(at < 0 ? [small("Add to the route", "+", () => change(withOrder(plan!, [...plan!.order, one.id])))] : [small("Earlier", "↑", () => move(one.id, at - 1), at === 0), small("Later", "↓", () => move(one.id, at + 1), at === last), small("Take off the route", "−", () => change(withOrder(plan!, plan!.order.filter((id) => id !== one.id))))]),
      small("Delete", "×", () => change(without(plan!, one.id))));
    line.dataset.id = one.id;
    line.ondragstart = (event) => { dragged = one.id; event.dataTransfer!.effectAllowed = "move"; event.dataTransfer!.setData("text/plain", one.name); };
    line.ondragover = (event) => { if (dragged && at >= 0) { event.preventDefault(); line.classList.add("over"); } };
    line.ondragleave = () => line.classList.remove("over");
    line.ondrop = (event) => { event.preventDefault(); if (dragged && dragged !== one.id) move(dragged, at); dragged = ""; };
    return line;
  };
  const panel = () => {
    if (problem) return body.replaceChildren(el("p", { role: "alert" }, problem));
    if (!plan) return;
    if (proposal) {
      const { plan: next, why, unknown, id, text } = proposal;
      const end = (take: boolean) => {
        proposal = undefined;
        say({ type: "done", proposal: id });
        // Made again, because places may have been added while it was shown.
        take ? change(readProposal(plan!, text, id)?.plan ?? next) : show();
      };
      const fresh = next.places.length - plan.places.length;
      return body.replaceChildren(el("section", { className: "maybe", ariaLabel: "Proposed by the agent" },
        el("h2", {}, "The agent proposes"), !!why && el("p", {}, why), el("ol", {}, ...next.order.map((one) => el("li", {}, placeOf(next, one).name, !plan!.places.some((it) => it.id === one) && el("small", {}, " new")))),
        el("p", {}, `${totalOf(next)}. Now: ${totalOf(plan) || "no route"}.${fresh ? " Where new places are comes from the agent, so check them." : ""}`), unknown.length > 0 && el("p", {}, `Not on this map: ${unknown.join(", ")}`),
        el("div", { className: "row" }, el("button", { className: "go", onclick: () => end(true) }, "Apply"), el("button", { onclick: () => end(false) }, "Dismiss"))));
    }
    const steps = stepsOf(plan);
    const aside = plan.places.filter((one) => !plan!.order.includes(one.id));
    const list = el("ol", {});
    for (const [at, id] of plan.order.entries()) {
      list.append(row(placeOf(plan, id), at));
      const step = steps[at];
      if (step) list.append(el("li", { className: "leg" }, step.leg?.line ? `${kmText(step.leg.km!)}, ${timeText(60 * step.leg.min!)} by ${step.leg.mode}` : `${kmText(step.straight)} in a straight line${step.leg ? ". No directions were found" : ""}`));
    }
    const modes = el("select", { ariaLabel: "How to travel", disabled: directing.endsWith("…"), onchange: () => { mode = modes.value; } }, ...[["foot", "Walk"], ["bike", "Cycle"], ["driving", "Drive"]].map(([value, label]) => el("option", { value, selected: value === mode }, label!)));
    const busy = directing.endsWith("…");
    body.replaceChildren(
      ...(plan.places.length ? [] : [el("p", {}, "Click the map to put a place on it.")]),
      list, ...(aside.length ? [el("h2", {}, "Not on the route"), el("ul", {}, ...aside.map((one) => row(one, -1)))] : []),
      ...(steps.length ? [el("p", { className: "total" }, el("b", {}, totalOf(plan)))] : []),
      el("div", { className: "row" },
        el("button", { disabled: plan.places.length < 3, title: "Goes to the nearest place next. Often good, not always the shortest", onclick: () => change(withOrder(plan!, suggest(plan!))) }, "Nearest next"),
        el("button", { disabled: !undone.length, title: "⌘Z or Ctrl+Z. With Shift it comes back", onclick: () => undo(undone, redone) }, "Undo"), el("button", { disabled: !plan.places.length, onclick: fit }, "Show all")),
      ...(may.route ? [el("div", { className: "row" }, modes, el("button", { disabled: !steps.length || busy, onclick: () => void direct() }, "Get directions"), el("small", {}, may.route))] : steps.length ? [el("small", {}, "These are estimates in straight lines, not ways to walk. Directions need a service, see Settings, Plugins.")] : []),
      ...(directing ? [el("p", { role: "status" }, directing)] : []));
  };

  const read = (text: string) => {
    try {
      plan = readPlan(text);
      problem = "";
    } catch {
      plan = undefined;
      problem = "This file could not be read as GeoJSON. It is left as it is.";
    }
  };
  const propose = ({ id, text }: { id: string; text: string }) => {
    const made = plan && readProposal(plan, text, id);
    proposal = made && { ...made, id, text };
    if (made) fit();
    show();
  };
  read(text);
  const inSight = ({ lat, lng }: { lat: number; lng: number }) => map.getBounds().contains([lat, lng]);
  keep(map, paper, { large, view, fit, lost: () => !!plan?.places.length && !plan.places.some(inSight) });
  if (given) propose(given);
  else show();

  return {
    propose,
    data: (text: string, now: number) => {
      rev = now;
      read(text);
      undone.length = redone.length = 0;
      const open = proposal;
      proposal = undefined;
      if (open) propose(open);
      if (!large) fit();
      show();
    },
  };
}
