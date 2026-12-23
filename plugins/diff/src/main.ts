import type { Heard, Init } from "../../../src/plugin-api.ts";
import { type Change, firstLines, type Hunk, linesIn, readDiff, sumOf, wordsFor } from "./diff.ts";

/** A patch can have hundreds of thousands of lines, and each is an element. More are made when they are asked for. */
const LINES = 3000;
const FILES = 1000;
/** A box on the canvas does not scroll. */
const FILES_IN_BOX = 100;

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
  document.body.replaceChildren(sum);
  if (!large) return document.body.append(...changes.slice(0, FILES_IN_BOX).map(title));
  // Small changes are open at the start, as long as they are not too many together.
  let left = LINES;
  const some = (from: number) => {
    for (const one of changes.slice(from, from + FILES)) {
      const open = changes.length === 1 || (one.added + one.removed <= 60 && linesIn(one.hunks) <= left);
      if (open) left -= linesIn(one.hunks);
      document.body.append(whole(one, open, choose));
    }
    const more = changes.length - from - FILES;
    if (more > 0) document.body.append(moreButton(more, "file", () => some(from + FILES)));
  };
  some(0);
}

function moreButton(count: number, what: string, run: () => void) {
  const button = el("button", "more", `Show more. ${count.toLocaleString("en")} ${what}${count === 1 ? "" : "s"} left`);
  button.onclick = () => { button.remove(); run(); };
  return button;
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
  const fill = () => { if (box.open && box.childElementCount === 1) box.append(one.hunks.length ? code(one.hunks) : el("p", "", one.kind === "binary" ? "Not text, so there is nothing to show." : "No lines are different.")); };
  box.ontoggle = fill;
  box.open = open;
  return el("section", "", tick, box);
}

function code(hunks: readonly Hunk[]) {
  const box = el("div", "code");
  const add = (hunks: readonly Hunk[]) => {
    const { first, rest } = firstLines(hunks, LINES);
    box.append(...first.map(part));
    if (rest.length) box.append(moreButton(linesIn(rest), "line", () => add(rest)));
  };
  add(hunks);
  return box;
}

function part({ about, lines }: Hunk) {
  const rows = lines.map(({ sign, text, before, after }) => el("tr", sign === "+" ? "in" : sign === "-" ? "out" : "", el("td", "at", String(before ?? "")), el("td", "at", String(after ?? "")), el("td", "sign", sign === "-" ? "−" : sign), el("td", "", text)));
  const from = lines[0];
  const table = el("table", "", el("caption", "", `Line ${from?.after ?? from?.before ?? 0}${about ? `, ${about}` : ""}`), el("tbody", "", ...rows));
  return table;
}
