import type { Heard, Init, Proposal } from "../../../src/plugin-api.ts";
import { draw, dress, fateOf, isHarmless, type Problem } from "./drawing.ts";
import { fit, readView, type Size, type View, zoom } from "./view.ts";
import { type Part, readProposal, spanOf, wordsFor } from "./words.ts";

/** Makes an element. Words go in as text, never as HTML: the file and agents can say anything. */
function el<K extends keyof HTMLElementTagNameMap>(name: K, more: Partial<HTMLElementTagNameMap[K]> = {}, ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const made = Object.assign(document.createElement(name), more);
  made.append(...inside);
  return made;
}

let port: MessagePort | undefined;
addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.type !== "init" || port) return;
  port = event.ports[0]!;
  const card = start(event.data as Init, port);
  port.onmessage = ({ data }: MessageEvent<Heard>) => {
    if (data.type === "data") card.data(data.text, data.rev);
    else if (data.type === "proposal") card.propose(data.proposal);
  };
});
parent.postMessage("ready", "*");

function start({ large, title, text, rev, view, look, proposal: given }: Init, port: MessagePort) {
  const { style } = document.documentElement;
  for (const [name, colour] of Object.entries(look.colours)) style.setProperty(`--${name}`, colour);
  Object.assign(style, { fontFamily: look.font, fontSize: `${13 * look.text}px`, colorScheme: look.dark ? "dark" : "light" });
  document.body.classList.toggle("large", large);
  dress(look);

  let source = text;
  let proposal: { id: string; text: string } | undefined;
  /** The file as it was before a proposal was taken. */
  let before: string | undefined;
  let chosen = new Map<string, Part>();

  const sheet = el("div", { id: "sheet" });
  const pane = el("div", { id: "pane", tabIndex: large ? 0 : -1 }, sheet);
  const told = el("div", { id: "told" });
  told.setAttribute("role", "status");
  const editor = el("textarea", { value: text, spellcheck: false, ariaLabel: "Source of the diagram, in Mermaid" });
  editor.setAttribute("autocapitalize", "off");
  const side = el("aside", { ariaLabel: "Source" });

  // ---- the drawing
  const moving = watchView(pane, sheet, large, large ? readView(view) : undefined, (now) => port.postMessage({ type: "state", text: now ? JSON.stringify(now) : "" }));
  let turn = 0;
  /** Draws the source, or the proposal. After a mistake the last good drawing stays. */
  const redraw = async () => {
    const mine = ++turn;
    const made = await draw(proposal?.text ?? source);
    if (mine !== turn) return;
    if ("problem" in made) {
      if (large && !proposal) say();
      return tell(made);
    }
    const drawn = clean(made.svg);
    if (!drawn) return tell({ problem: "This could not be drawn." });
    drawn.setAttribute("role", large ? "group" : "img");
    drawn.setAttribute("aria-label", title);
    Object.assign(drawn.style, { width: `${made.width}px`, height: `${made.height}px`, maxWidth: "none" });
    sheet.replaceChildren(drawn);
    moving.drawn(made);
    // With the edge that is left around it, in a box of the usual width.
    if (!large) { const k = Math.min(1.2, (pane.clientWidth - 20) / made.width); port.postMessage({ type: "shape", width: pane.clientWidth, height: made.height * k + 20 }); }
    if (large && !proposal) partsOf(drawn);
    tell();
  };
  const tell = (what?: Problem) => {
    pane.classList.toggle("old", !!what && sheet.childElementCount > 0);
    const words = what && `${what.line ? `Line ${what.line}: ` : ""}${what.problem}`;
    const line = what?.line;
    told.replaceChildren(...(words ? [words, ...(large && line && !proposal ? [" ", el("button", { className: "lk", onclick: () => { editor.focus(); editor.setSelectionRange(...spanOf(editor.value, line)); } }, "Go to the line")] : [])] : []));
    const take = side.querySelector<HTMLButtonElement>(".go");
    if (take) take.disabled = !!what;
  };

  // ---- choosing parts of it for a question
  const say = () => port.postMessage({ type: "selection", ...wordsFor(source, [...chosen.values()]) });
  const partsOf = (drawn: SVGElement) => {
    const names = new Map([...drawn.querySelectorAll<SVGElement>(".edge[data-ast], .transition[data-ast]")].map((one) => [one.dataset.id, one.dataset.ast]));
    const old = chosen;
    chosen = new Map();
    for (const one of drawn.querySelectorAll<SVGElement>("g[data-ast], g.edgeLabel[data-id]")) {
      const id = one.dataset.ast ?? names.get(one.dataset.id) ?? one.dataset.id!;
      // The lines of a label are pieces of their own, and somebody in a sequence is there twice.
      const texts = [...one.querySelectorAll("text")].map((text) => [...(text.querySelector("tspan") ? text.children : [text])].map((piece) => piece.textContent).join(" "));
      const words = [...new Set(texts)].join(" ").replace(/\s+/g, " ").trim().slice(0, 200);
      if (!words) continue;
      // Two arrows can go the same way, each with its own words.
      const key = `${id} ${words}`;
      if (old.has(key)) chosen.set(key, { id, words });
      const mark = () => { one.classList.toggle("chosen", chosen.has(key)); one.setAttribute("aria-pressed", String(chosen.has(key))); };
      const toggle = () => { chosen.has(key) ? chosen.delete(key) : chosen.set(key, { id, words }); mark(); say(); };
      one.classList.add("part");
      for (const [name, value] of [["tabindex", "0"], ["role", "button"], ["aria-label", `Ask about ${words}`]] as const) one.setAttribute(name, value);
      one.addEventListener("click", (event) => { event.stopPropagation(); toggle(); });
      one.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); } });
      mark();
    }
    say();
  };

  // ---- the source beside it
  let pause: ReturnType<typeof setTimeout> | undefined;
  const save = (next: string) => {
    source = next;
    port.postMessage({ type: "save", text: next, rev });
  };
  editor.oninput = () => {
    if (before !== undefined) { before = undefined; beside(); }
    save(editor.value);
    clearTimeout(pause);
    pause = setTimeout(() => void redraw(), 300);
  };
  /** Puts other words in the editor, and leaves the cursor where it was. */
  const put = (next: string) => {
    const { selectionStart, selectionEnd } = editor;
    if (editor.value !== next) { editor.value = next; editor.setSelectionRange(selectionStart, selectionEnd); }
  };
  const change = (next: string) => { save(next); put(next); };
  const beside = () => {
    if (!proposal) {
      const undo = () => { change(before!); before = undefined; beside(); editor.focus(); void redraw(); };
      // The editor stays where it is, because it would lose the cursor.
      if (!editor.isConnected) side.replaceChildren(editor, told);
      side.querySelector(".taken")?.remove();
      if (before !== undefined) side.prepend(el("p", { className: "taken" }, "The proposal is in the file now. ", el("button", { onclick: undo }, "Undo")));
      return;
    }
    const { id, text: next } = proposal;
    const end = (take: boolean) => {
      proposal = undefined;
      port.postMessage({ type: "done", proposal: id });
      if (take) { before = source; change(next); }
      beside();
      editor.focus();
      void redraw();
    };
    side.replaceChildren(el("h2", {}, "The agent proposes"), el("p", {}, "The drawing shows how it would be. Your file is as it was."), el("pre", { tabIndex: 0 }, next), told,
      el("div", { className: "row" }, el("button", { className: "go", onclick: () => end(true) }, "Apply"), el("button", { onclick: () => end(false) }, "Dismiss")));
  };
  const propose = ({ id, text }: Proposal) => {
    const next = readProposal(text);
    if (!large || next === undefined) return;
    proposal = { id, text: next };
    moving.all();
    beside();
    void redraw();
  };

  if (large) document.body.append(side, el("main", {}, moving.buttons, pane));
  else document.body.append(pane, told);
  if (large) beside();
  if (given) propose(given);
  if (!proposal) void redraw();

  return {
    propose,
    data: (next: string, now: number) => {
      rev = now;
      if (next !== source) before = undefined;
      source = next;
      put(next);
      if (large) beside();
      clearTimeout(pause);
      void redraw();
    },
  };
}

/** The drawing as elements. Mermaid lets nothing harmful through, and this holds also when it has a mistake. */
function clean(svg: string): SVGElement | undefined {
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  if (root.localName !== "svg" || !(root instanceof SVGElement)) return undefined;
  for (const one of [root, ...root.querySelectorAll("*")]) {
    const fate = fateOf(one.localName);
    if (fate === "drop") one.remove();
    else if (fate === "open") one.replaceWith(...one.childNodes);
    else for (const { name, value } of [...one.attributes]) if (!isHarmless(name, value)) one.removeAttribute(name);
  }
  return document.adoptNode(root);
}

/** Moves and zooms the drawing with a mouse, fingers and keys, in the same way as the canvas of Wanderful. */
function watchView(pane: HTMLElement, sheet: HTMLElement, large: boolean, kept: View | undefined, keep: (view: View | undefined) => void) {
  let size: Size | undefined;
  let view: View = kept ?? { x: 0, y: 0, k: 1 };
  /** Shows all of it, until the user moves it. */
  let whole = !kept;
  const show = () => { sheet.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`; };
  const refit = () => {
    if (whole && size && pane.clientWidth) view = fit(size, { width: pane.clientWidth, height: pane.clientHeight }, large ? 32 : 10, large ? 1.5 : 1.2);
    show();
  };
  let later: ReturnType<typeof setTimeout> | undefined;
  const go = (next: View | undefined) => {
    whole = !next;
    if (next) view = next;
    refit();
    clearTimeout(later);
    later = setTimeout(() => keep(next), 300);
  };
  const middle = () => ({ x: pane.clientWidth / 2, y: pane.clientHeight / 2 });
  const button = (sign: string, label: string, run: () => void) => el("button", { title: label, ariaLabel: label, onclick: run }, sign);
  const buttons = el("div", { id: "zoom" }, button("−", "Smaller", () => go(zoom(view, 1 / 1.3, middle()))), button("+", "Larger", () => go(zoom(view, 1.3, middle()))), button("Show all", "Show all of it", () => go(undefined)));
  new ResizeObserver(refit).observe(pane);
  const drawn = (now: Size) => { size = now; refit(); };
  const all = () => go(undefined);
  if (!large) return { drawn, buttons, all };

  pane.addEventListener("wheel", (event) => {
    event.preventDefault();
    const box = pane.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) go(zoom(view, Math.exp(-event.deltaY * 0.01), { x: event.clientX - box.left, y: event.clientY - box.top }));
    else go({ ...view, x: view.x - event.deltaX, y: view.y - event.deltaY });
  }, { passive: false });

  const fingers = new Map<number, { x: number; y: number }>();
  let far = 0;
  const spread = () => { const [a, b] = [...fingers.values()]; return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) } : { ...a!, apart: 0 }; };
  pane.onpointerdown = (event) => {
    if (event.button) return;
    if (!fingers.size) far = 0;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };
  pane.onpointermove = (event) => {
    const last = fingers.get(event.pointerId);
    if (!last) return;
    far += Math.hypot(event.clientX - last.x, event.clientY - last.y);
    const was = spread();
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    // A press that hardly moves chooses a part.
    if (far < 5) return;
    if (!pane.hasPointerCapture(event.pointerId)) pane.setPointerCapture(event.pointerId);
    const now = spread();
    const box = pane.getBoundingClientRect();
    const moved = { ...view, x: view.x + now.x - was.x, y: view.y + now.y - was.y };
    go(was.apart && now.apart ? zoom(moved, now.apart / was.apart, { x: now.x - box.left, y: now.y - box.top }) : moved);
  };
  pane.onpointerup = pane.onpointercancel = (event) => void fingers.delete(event.pointerId);
  // What ends a move is no choice.
  pane.addEventListener("click", (event) => { if (far >= 5) event.stopPropagation(); far = 0; }, { capture: true });

  pane.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[event.key];
    if (step) go({ ...view, x: view.x + step[0]!, y: view.y + step[1]! });
    else if (event.key === "+" || event.key === "=") go(zoom(view, 1.3, middle()));
    else if (event.key === "-") go(zoom(view, 1 / 1.3, middle()));
    else if (event.key === "0") go(undefined);
    else return;
    event.preventDefault();
  });
  // A part that gets the focus by key comes into view.
  pane.addEventListener("focusin", ({ target }) => {
    if (target === pane || !(target as Element).matches(":focus-visible")) return;
    const [one, box] = [(target as Element).getBoundingClientRect(), pane.getBoundingClientRect()];
    if (one.left < box.left || one.top < box.top || one.right > box.right || one.bottom > box.bottom) go({ ...view, x: view.x + box.left + box.width / 2 - (one.left + one.right) / 2, y: view.y + box.top + box.height / 2 - (one.top + one.bottom) / 2 });
  });
  return { drawn, buttons, all };
}
