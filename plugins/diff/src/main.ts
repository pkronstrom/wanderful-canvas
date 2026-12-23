import type { Heard, Init } from "../../../src/plugin-api.ts";
import { type Change, type Hunk, readDiff, sumOf, wordsFor } from "./diff.ts";

/** Makes an element. Words go in as text, never as HTML: a patch can hold anything. */
function el<K extends keyof HTMLElementTagNameMap>(name: K, className = "", ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const made = document.createElement(name);
  made.className = className;
  made.append(...inside);
  return made;
}

let port: MessagePort | undefined;
addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.type !== "init" || port) return;
  port = event.ports[0]!;
  const init = event.data as Init;
  dress(init);
  show(init.text, init.large);
  port.onmessage = ({ data }: MessageEvent<Heard>) => { if (data.type === "data") show(data.text, init.large); };
});
parent.postMessage("ready", "*");

function dress({ look, large }: Init) {
  const { style } = document.documentElement;
  for (const [name, colour] of Object.entries(look.colours)) style.setProperty(`--${name}`, colour);
  Object.assign(style, { fontFamily: look.font, fontSize: `${13 * look.text}px`, colorScheme: look.dark ? "dark" : "light" });
  document.body.classList.toggle("large", large);
}

function show(text: string, large: boolean) {
  const changes = readDiff(text);
  const chosen = new Set<Change>();
  const choose = (one: Change, on: boolean) => {
    on ? chosen.add(one) : chosen.delete(one);
    port!.postMessage({ type: "selection", ...wordsFor(changes.filter((one) => chosen.has(one))) });
  };
  if (large) port!.postMessage({ type: "selection", label: "", text: "" });
  if (!changes.length) return document.body.replaceChildren(el("p", "sum", text.trim() ? "No changes were found in this file. Its text is:" : "This file is empty."), el("pre", "", text.slice(0, 100_000)));
  const sum = el("p", "sum", sumOf(changes), ...(large ? [el("span", "", "Tick files to ask only about them")] : []));
  document.body.replaceChildren(sum, ...changes.map((one) => (large ? whole(one, changes.length === 1 || one.added + one.removed <= 60, choose) : title(one))));
}

function title(one: Change) {
  const name = el("b", "", one.from ? `${one.from} → ${one.name}` : one.name);
  return el("div", "file", name, el("span", "kind", one.kind === "changed" ? "" : one.kind), el("ins", "", `+${one.added}`), el("del", "", `−${one.removed}`));
}

/** The lines are made when it is opened first: a patch can have thousands. */
function whole(one: Change, open: boolean, choose: (one: Change, on: boolean) => void) {
  const tick = el("input");
  Object.assign(tick, { type: "checkbox", ariaLabel: `Ask about ${one.name}`, onchange: () => choose(one, tick.checked) });
  const box = el("details", "", el("summary", "", title(one)));
  const fill = () => { if (box.open && box.childElementCount === 1) box.append(one.hunks.length ? el("div", "code", ...one.hunks.map(part)) : el("p", "", one.kind === "binary" ? "Not text, so there is nothing to show." : "No lines are different.")); };
  box.ontoggle = fill;
  box.open = open;
  return el("section", "", tick, box);
}

function part({ about, lines }: Hunk) {
  const rows = lines.map(({ sign, text, before, after }) => el("tr", sign === "+" ? "in" : sign === "-" ? "out" : "", el("td", "at", String(before ?? "")), el("td", "at", String(after ?? "")), el("td", "sign", sign === "-" ? "−" : sign), el("td", "", text)));
  const from = lines[0];
  const table = el("table", "", el("caption", "", `Line ${from?.after ?? from?.before ?? 0}${about ? `, ${about}` : ""}`), el("tbody", "", ...rows));
  return table;
}
