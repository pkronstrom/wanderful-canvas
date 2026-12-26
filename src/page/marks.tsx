import { memo, type PointerEvent as ReactPointer, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { whichOf } from "../marks.ts";
import type { Anchor, Drawn, Mark, NodeLayout, Note } from "../shared.ts";
import { useCommands, useViewing } from "./commands.ts";
import { useItems } from "./item.tsx";
import { type Rect, zIndexOf } from "./layout.ts";
import { fingersDraw, isShape, type Paint, PaintBar, penSeen, type Tool } from "./paint-bar.tsx";
import { Icon } from "./parts.tsx";
import { quoted, sourced } from "./quote.ts";
import { hits, outline, pulled, thinned } from "./strokes.ts";

/** So wide is what grows with its box: a picture, a page or a sketch. Words keep their size, and what is drawn at them too. */
const WIDE = 1000;
/** Thin and thick on the canvas, for lines and for letters. */
const LINES = [3, 8];
const LETTERS = [16, 28];
const TOOLS: Tool[] = ["select", "pin", "pen", "line", "arrow", "rect", "ellipse", "text", "eraser"];
const BLOCKS = "li, p, h1, h2, h3, h4, h5, h6, blockquote, pre, tr";

/** What can be drawn on in a box: where its content starts on the screen, how much one step is, and the part that shows. */
type Surface = { el: Element; x: number; y: number; unit: number; view: DOMRect; /** Its pieces of text, and the question each is in. Read once, because there can be many marks. */ words?: Map<string, { els: Element[]; texts: string[] }> };
/** What moves with the marks, the most exact first: a picture and not the space beside it, the words and not their box. */
const SURFACES = [".sk>svg", ".web", ".is-image .ibody>img", ".sc", ".nv", ".ibody"];

function surfaceOf(node: Element): Surface | undefined {
  const el = SURFACES.map((one) => (one.startsWith(".is-") && !node.matches(".is-image") ? null : node.querySelector(one.replace(".is-image ", "")))).find((one) => !!one);
  if (!el) return undefined;
  const view = el.getBoundingClientRect();
  if (!view.width || !view.height) return undefined;
  const ratio = el instanceof HTMLImageElement ? el.naturalWidth / el.naturalHeight : el instanceof SVGSVGElement ? el.viewBox.baseVal.width / el.viewBox.baseVal.height : 0;
  if (ratio) {
    const w = Math.min(view.width, view.height * ratio);
    return { el, x: view.left + (view.width - w) / 2, y: view.top + (view.height - w / ratio) / 2, unit: w / WIDE, view };
  }
  const z = view.width / (el as HTMLElement).offsetWidth;
  return { el, x: view.left, y: view.top - el.scrollTop * z, unit: el.matches(".web") ? view.width / WIDE : z, view };
}

const wordsOf = (block: Element) => (block.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
const exchangeOf = (one?: Element | null) => one?.closest<HTMLElement>("[data-ex]")?.dataset.ex;
function wordsIn(surface: Surface, exchange = "") {
  if (!surface.words) {
    surface.words = new Map();
    for (const el of surface.el.querySelectorAll(BLOCKS)) {
      const at = exchangeOf(el) ?? "";
      const known = surface.words.get(at) ?? { els: [], texts: [] };
      surface.words.set(at, known);
      known.els.push(el);
      known.texts.push(wordsOf(el));
    }
  }
  return surface.words.get(exchange) ?? { els: [], texts: [] };
}
/** How much further down a mark is than where it was made, because its words moved. Nothing when what it belongs to does not show. */
function movedBy(look: Drawn | Note, surface: Surface): number | undefined {
  const { near, exchange, down = 0, from } = look;
  const said = exchange ? surface.el.querySelector(`[data-ex="${CSS.escape(exchange)}"]`) : undefined;
  if (exchange && !said) return undefined;
  if (said && !said.classList.contains("op")) {
    // Folded to one line. A comment can still be found there, but a drawing has nothing to be around.
    const row = said.getBoundingClientRect();
    return isNote(look) && look.kind === "pin" ? (row.top + row.height / 2 - surface.y) / surface.unit - look.y : undefined;
  }
  if (from === undefined) return 0;
  const { els, texts } = wordsIn(surface, exchange);
  const block = els[whichOf(texts, look)] ?? (near ? undefined : said);
  if (!block) return 0;
  const box = block.getBoundingClientRect();
  return (box.top + box.height * down - surface.y) / surface.unit - from;
}
/** The words at a place on the screen. */
function anchorAt(surface: Surface | undefined, clientX: number, clientY: number): Anchor {
  if (!surface) return {};
  const found = document.elementsFromPoint(clientX, clientY).find((one) => surface.el.contains(one));
  const said = [...surface.el.querySelectorAll<HTMLElement>("[data-ex]")];
  // Beside the words, it is the question at that height.
  const exchange = exchangeOf(found) ?? (said.find((one) => one.getBoundingClientRect().bottom >= clientY) ?? said.at(-1))?.dataset.ex;
  const inside = exchange ? { exchange } : {};
  const y = (clientY - surface.y) / surface.unit;
  const block = found?.closest(BLOCKS);
  if (!block || !surface.el.contains(block) || !wordsOf(block)) {
    const top = said.find((one) => one.dataset.ex === exchange)?.getBoundingClientRect().top;
    return top === undefined ? {} : { ...inside, down: 0, from: (top - surface.y) / surface.unit };
  }
  const box = block.getBoundingClientRect();
  const { els, texts } = wordsIn(surface, exchange);
  const near = wordsOf(block);
  const nth = texts.slice(0, els.indexOf(block)).filter((one) => one === near).length;
  return { near, ...(nth ? { nth } : {}), ...inside, down: Math.max(0, Math.min(1, (clientY - box.top) / box.height)), from: y };
}
const isNote = (look: Drawn | Note): look is Note => "kind" in look;
const linesOf = (note: Note) => note.text.split("\n");
function touches(look: Drawn | Note, x: number, y: number, reach: number): boolean {
  if (!isNote(look)) return hits(look, x, y, reach);
  if (look.kind === "pin") return Math.hypot(look.x - x, look.y - y) <= reach + 12;
  const lines = linesOf(look);
  return x > look.x - reach && x < look.x + Math.max(...lines.map((one) => one.length)) * look.size * 0.55 + reach && y > look.y - reach && y < look.y + lines.length * look.size * 1.3 + reach;
}

/** `text`: words that are not stored yet, written after `before`. */
export type OpenNote = { mark: Mark; x: number; y: number; fresh?: boolean; text?: string; before?: string; /** Opened to ask, so Enter asks. */ asking?: boolean };
type Open = (note: OpenNote) => void;
/** What is being written is kept in the browser until the server has it. */
const keptAt = ({ tab, id }: Mark) => `note:${tab}:${id}`;
/** A comment on this canvas that was being written when the page was closed. */
export function keptNote(tab: string, marks: readonly Mark[]): OpenNote | undefined {
  const key = Object.keys(localStorage).find((one) => one.startsWith(`note:${tab}:`));
  if (!key) return undefined;
  try {
    const { mark, text, before } = JSON.parse(localStorage.getItem(key)!) as { mark: Mark; text: string; before: string };
    return { mark, text, before, fresh: !marks.some((one) => one.id === mark.id && !one.removed), x: innerWidth / 2 - 140, y: innerHeight / 3 };
  } catch {
    localStorage.removeItem(key);
    return undefined;
  }
}

/** Only drawn again when it changed, because its outline is much to work out. */
const Line = memo(function Line({ look, moved }: { look: Drawn; moved: number }) {
  const drawn = useRef<{ look: Drawn; path: string }>(undefined);
  if (drawn.current?.look !== look) drawn.current = { look, path: outline(look) };
  return <path transform={`translate(0 ${moved})`} fill={look.colour} d={drawn.current!.path} />;
});

/** Where the pins are, from the corner of their box, or on the canvas. Those that do not show are not there. */
export type Pins = Record<string, { x: number; y: number }>;
type Found = (node: string, pins: Pins) => void;

/** The marks on one box, or on the canvas itself. */
function Group({ marks, numbers, node, z, rect, tick, zoom, open, active, found }: { marks: Mark[]; numbers: ReadonlyMap<string, number>; /** Without one: the canvas. */ node?: string; /** The layer of the box. */ z?: number; rect?: Rect; tick: number; zoom: () => number; open: Open; active: string; found: Found }) {
  const [at, setAt] = useState<{ left: number; top: number; w: number; h: number; x: number; y: number; unit: number; moved: Record<string, number> }>();
  const [loaded, setLoaded] = useState(0);
  const layer = useRef<HTMLDivElement>(null);
  // Looked at after everything else has its place.
  useLayoutEffect(() => {
    if (!node) return;
    const box = layer.current!.parentElement!.querySelector(`[data-node="${CSS.escape(node)}"]`);
    const surface = box && surfaceOf(box);
    if (!box || !surface) return setAt(undefined);
    const [z, from] = [zoom(), box.getBoundingClientRect()];
    const next = {
      left: (surface.view.left - from.left) / z, top: (surface.view.top - from.top) / z, w: surface.view.width / z, h: surface.view.height / z,
      x: (surface.x - surface.view.left) / z, y: (surface.y - surface.view.top) / z, unit: surface.unit / z,
      moved: Object.fromEntries(marks.flatMap(({ id, look }) => { const down = movedBy(look, surface); return down === undefined ? [] : [[id, down]]; })),
    };
    // Before a canvas or a picture has its size there is no place yet. It is looked for again when it has.
    if (![next.x, next.y, next.unit].every(Number.isFinite)) return setAt(undefined);
    const flat = (one: typeof at) => JSON.stringify(one, (_, value) => (typeof value === "number" ? Math.round(value * 100) / 100 : value));
    setAt((old) => (flat(old) === flat(next) ? old : next));
  }, [marks, node, rect?.w, rect?.h, tick, loaded, zoom]);
  // A picture or a page that comes in later, and words that wrap in another way.
  useEffect(() => {
    const box = node && layer.current!.parentElement!.querySelector(`[data-node="${CSS.escape(node)}"]`);
    if (!box) return;
    let frame = 0;
    const look = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setLoaded((n) => n + 1)); };
    const words = new MutationObserver(look);
    words.observe(box, { childList: true, subtree: true, characterData: true });
    // "toggle": the details of a tool were opened or closed.
    for (const what of ["load", "toggle"]) box.addEventListener(what, look, true);
    return () => { cancelAnimationFrame(frame); words.disconnect(); for (const what of ["load", "toggle"]) box.removeEventListener(what, look, true); };
  }, [node]);
  const place = node ? at : { left: 0, top: 0, w: 1, h: 1, x: 0, y: 0, unit: 1, moved: {} as Record<string, number> };
  /** Undefined: what it belongs to does not show. */
  const downOf = ({ id }: Mark) => (node ? place!.moved[id] : 0);
  /** Where a pin is in this layer, unless it is out of sight. */
  const pinAt = ({ id, look }: Mark) => {
    const down = place && (node ? place.moved[id] : 0);
    if (!place || down === undefined || !isNote(look) || look.kind !== "pin") return undefined;
    const [x, y] = [place.x + look.x * place.unit, place.y + (look.y + down) * place.unit];
    return node && (x < -4 || y < -4 || x > place.w + 4 || y > place.h + 4) ? undefined : { x, y };
  };
  useLayoutEffect(() => {
    found(node ?? "", Object.fromEntries(marks.flatMap((mark) => {
      const pin = pinAt(mark);
      return pin ? [[mark.id, { x: pin.x + place!.left, y: pin.y + place!.top }]] : [];
    })));
  }, [marks, at, node, found]);
  const show = (mark: Mark) => (event: React.SyntheticEvent) => {
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    open({ mark, x: box.right, y: box.top });
  };
  return (
    <div ref={layer} className="drawn" style={{ left: (rect?.x ?? 0) + (place?.left ?? 0), top: (rect?.y ?? 0) + (place?.top ?? 0), width: place?.w ?? 0, height: place?.h ?? 0, ["--layer" as string]: node && zIndexOf(z) }}>
      {place && <svg className={node ? "" : "all"}><g transform={`translate(${place.x} ${place.y}) scale(${place.unit})`}>
        {marks.map((mark) => {
          const { id, look } = mark;
          const down = downOf(mark);
          if (down === undefined) return null;
          if (!isNote(look)) return <Line key={id} look={look} moved={down} />;
          if (look.kind !== "text") return null;
          return (
            <text key={id} data-mark={id} x={look.x} y={look.y + down} fill={look.colour} fontSize={look.size} tabIndex={0} role="button" aria-label={`Text: ${look.text}`}
              onPointerDown={(event) => event.stopPropagation()} onClick={show(mark)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); show(mark)(event); } }}>
              {linesOf(look).map((line, i) => <tspan key={i} x={look.x} dy={i ? "1.3em" : "1em"}>{line || " "}</tspan>)}
            </text>
          );
        })}
      </g></svg>}
      {place && marks.map((mark) => {
        const pin = pinAt(mark);
        if (!pin || !isNote(mark.look)) return null;
        const { x, y } = pin;
        return <button key={mark.id} type="button" className={`pinned ${mark.look.asked && mark.look.asked === active ? "on" : ""}`} data-mark={mark.id} style={{ left: x, top: y, background: mark.look.colour }} onPointerDown={(event) => event.stopPropagation()} onClick={show(mark)} title={mark.look.text} aria-label={`Comment ${numbers.get(mark.id)}: ${mark.look.text}`}>{numbers.get(mark.id)}</button>;
      })}
    </div>
  );
}

/** Everything that was drawn and written on this canvas. It lies over the boxes, and only comments and words take the pointer. */
export function Marks({ marks, rects, layers, tick, zoom, open, active, found }: { marks: Mark[]; rects: ReadonlyMap<string, Rect>; layers: ReadonlyMap<string, number | undefined>; tick: number; zoom: () => number; open: Open; /** The chosen conversation: its comment is marked. */ active: string; found: Found }) {
  const numbers = new Map(marks.filter(({ look }) => isNote(look) && look.kind === "pin").map((mark, i) => [mark.id, i + 1]));
  const groups = Map.groupBy(marks, (mark) => mark.on ?? "");
  return [...groups].map(([node, some]) => (node && !rects.has(node) ? null : <Group key={node} marks={some} numbers={numbers} node={node || undefined} z={layers.get(node)} rect={rects.get(node)} tick={tick} zoom={zoom} open={open} active={active} found={found} />));
}

type Under = { on?: string; x: number; y: number; unit: number; /** One step of the canvas on the screen. */ z: number; surface?: Surface };
type Spot = { clientX: number; clientY: number };
/** What is at a place on the screen: the content of a box, or the canvas. */
function underAt(world: Element, z: number, { clientX, clientY }: Spot): Under {
  const node = document.elementsFromPoint(clientX, clientY).map((one) => one.closest<HTMLElement>("[data-node]")).find((one) => one && world.contains(one));
  const surface = node && !node.matches(".draft") ? surfaceOf(node) : undefined;
  if (surface && clientX >= surface.view.left && clientX <= surface.view.right && clientY >= surface.view.top && clientY <= surface.view.bottom)
    return { on: node!.dataset.node, x: surface.x, y: surface.y, unit: surface.unit, z, surface };
  const { left, top } = world.getBoundingClientRect();
  return { x: left, y: top, unit: z, z };
}
const inside = ({ x, y, unit }: Under, event: Spot): [number, number] => [(event.clientX - x) / unit, (event.clientY - y) / unit];

/** What was just drawn, on the screen: the place on its line for a comment, and how far it goes. */
type Around = { edge: Spot; left: number; top: number; right: number; bottom: number };
function around(points: readonly (readonly number[])[]): Around {
  const all = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  let edge: Spot = { clientX: -Infinity, clientY: 0 };
  for (const [x, y] of points as [number, number][]) {
    all.left = Math.min(all.left, x); all.right = Math.max(all.right, x); all.top = Math.min(all.top, y); all.bottom = Math.max(all.bottom, y);
    if (x - y > edge.clientX - edge.clientY) edge = { clientX: x, clientY: y };
  }
  return { ...all, edge };
}
const middleOf = ({ left, top, right, bottom }: Around): Spot => ({ clientX: (left + right) / 2, clientY: (top + bottom) / 2 });

/** A question about what was drawn around. It stands on the line, and is about everything inside. */
function askAt(on: Parameters<typeof noteAt>[0], drawn: Around): OpenNote {
  const middle = middleOf(drawn);
  const note = noteAt({ ...on, marks: [] }, middle, "pin");
  const look = note.mark.look as Note;
  const { x, y, unit, surface } = underAt(on.world, on.zoom, middle);
  const part = (value: number) => Math.round(Math.max(0, Math.min(1, value)) * 100);
  const view = surface?.view;
  const spot = look.spot && view && `between ${part((drawn.left - view.left) / view.width)} and ${part((drawn.right - view.left) / view.width)} % from the left, and between ${part((drawn.top - view.top) / view.height)} and ${part((drawn.bottom - view.top) / view.height)} % from the top`;
  const mark = { ...note.mark, look: { ...look, x: (drawn.edge.clientX - x) / unit, y: (drawn.edge.clientY - y) / unit, ...(spot ? { spot } : {}) } };
  return { mark, x: drawn.right + 6, y: drawn.top, fresh: true, asking: true };
}

/** A new comment or text at a place on the screen, or the one that is there already. */
export function noteAt({ tab, marks, paint, world, zoom }: { tab: string; marks: Mark[]; paint: Paint; world: Element; zoom: number }, event: Spot, kind: Note["kind"]): OpenNote {
  const at = { x: event.clientX + 12, y: event.clientY };
  const there = document.elementsFromPoint(event.clientX, event.clientY).find((one) => one.closest("[data-mark]"))?.closest<HTMLElement>("[data-mark]");
  const known = there && marks.find((mark) => mark.id === there.dataset.mark);
  if (known) return { mark: known, ...at };
  const place = underAt(world, zoom, event);
  const [x, y] = inside(place, event);
  const words = anchorAt(place.surface, event.clientX, event.clientY);
  const part = (value: number) => `${Math.round(Math.max(0, Math.min(1, value)) * 100)} %`;
  const { view } = place.surface ?? {};
  const look: Note = {
    kind, x, y, colour: paint.colour, size: (LETTERS[paint.thick ? 1 : 0]! * place.z) / place.unit, text: "", ...words,
    ...(view && !words.near && !words.exchange ? { spot: `${part((event.clientX - view.left) / view.width)} from the left and ${part((event.clientY - view.top) / view.height)} from the top` } : {}),
  };
  return { mark: { id: crypto.randomUUID(), tab, on: place.on, look, removed: false }, ...at, fresh: true };
}

/** While something is drawn: takes the pointer over the whole map, and shows the bar. */
export function Painter({ tab, marks, paint, set, world, zoom, open, undo, redo, done }: {
  tab: string; marks: Mark[]; paint: Paint; set(paint: Paint): void; world: RefObject<HTMLDivElement | null>; zoom: () => number; open: Open; undo?: () => void; redo?: () => void; done(): void;
}) {
  const act = useCommands();
  const line = useRef<SVGPathElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const drawing = useRef<{ pointer: number; pen: boolean; under: Under; stroke?: Drawn; gone: Set<string>; swipe: string }>(undefined);
  const { tool, colour, thick } = paint;
  /** What was drawn last, to ask about right there. It comes after a moment, so that it is not in the way of the next stroke. */
  const [last, setLast] = useState<{ id: string; drawn: Around }>();
  const soon = useRef(0);
  const forget = () => { clearTimeout(soon.current); setLast(undefined); };
  useEffect(() => {
    const away = () => forget();
    addEventListener("wheel", away, { capture: true, passive: true });
    addEventListener("resize", away);
    return () => { clearTimeout(soon.current); removeEventListener("wheel", away, true); removeEventListener("resize", away); };
  }, []);
  useEffect(forget, [paint]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector(".notepop, .reader, dialog[open], [role=dialog], [role=menu], .cm")) return;
      event.preventDefault();
      event.stopPropagation();
      done();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [done]);

  const under = (event: Spot) => underAt(world.current!, zoom(), event);
  const erase = (event: ReactPointer) => {
    const [mine, place] = [drawing.current!, under(event)];
    const all: Under[] = place.on ? [place, { ...place, on: undefined, ...(({ left, top }) => ({ x: left, y: top }))(world.current!.getBoundingClientRect()), unit: place.z }] : [place];
    const hit = marks.filter((mark) => {
      const spot = all.find((one) => one.on === mark.on);
      if (!spot || mine.gone.has(mark.id)) return false;
      const [x, y] = inside(spot, event);
      const down = spot.surface ? movedBy(mark.look, spot.surface) : 0;
      return down !== undefined && touches(mark.look, x, y - down, (8 * spot.z) / spot.unit);
    });
    for (const { id } of hit) mine.gone.add(id);
    if (hit.length) void act.setMarks(hit.map((mark) => ({ ...mark, removed: true })), mine.swipe);
  };
  const local = (event: { clientX: number; clientY: number }): [number, number] => {
    const { left, top } = sheet.current!.getBoundingClientRect();
    return [event.clientX - left, event.clientY - top];
  };
  const down = (event: ReactPointer) => {
    forget();
    const pen = event.pointerType === "pen";
    // A hand that rests beside the pen does nothing, and a pen takes over from one that came first.
    if (drawing.current?.pen && !pen) return event.stopPropagation();
    const note = tool === "pin" || tool === "text";
    if (pen) penSeen();
    else if (event.pointerType === "touch" && !note && !fingersDraw()) return;
    // Two fingers move the map.
    if (!event.isPrimary) { drawing.current = undefined; line.current!.setAttribute("d", ""); return; }
    if (event.button !== 0 && event.button !== 5) return;
    event.stopPropagation();
    if (note) return;
    sheet.current!.setPointerCapture(event.pointerId);
    drawing.current = { pointer: event.pointerId, pen, under: under(event), gone: new Set(), swipe: crypto.randomUUID() };
    if (tool === "eraser" || event.button === 5) return erase(event);
    const size = LINES[thick ? 1 : 0]! * zoom();
    drawing.current.stroke = { colour, size, points: [[...local(event), event.pressure || 0.5]], ...(isShape(tool) ? { shape: tool } : { even: event.pointerType !== "pen" }) };
    line.current!.setAttribute("fill", colour);
  };
  const moved = (event: ReactPointer) => {
    const mine = drawing.current;
    if (mine?.pointer !== event.pointerId) return;
    event.stopPropagation();
    const { stroke } = mine;
    if (!stroke) return erase(event);
    if (stroke.shape) stroke.points = [stroke.points[0]!, [...pulled(stroke, local(event), event.shiftKey), 0.5]];
    else {
      const all = event.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const one of all.length ? all : [event.nativeEvent]) stroke.points.push([...local(one), one.pressure || 0.5]);
    }
    line.current!.setAttribute("d", outline(stroke, false));
  };
  const up = (event: ReactPointer) => {
    const mine = drawing.current;
    if (mine?.pointer !== event.pointerId) return;
    event.stopPropagation();
    drawing.current = undefined;
    line.current!.setAttribute("d", "");
    if (event.type === "pointercancel" || !mine.stroke) return;
    const { stroke, under: place } = mine;
    // A click makes a dot with the pen, but no shape.
    if (stroke.shape && (stroke.points.length < 2 || Math.hypot(stroke.points[1]![0] - stroke.points[0]![0], stroke.points[1]![1] - stroke.points[0]![1]) < 5)) return;
    const { left, top } = sheet.current!.getBoundingClientRect();
    const tidy = (value: number) => Math.round(value * 10) / 10;
    const points = stroke.points.map(([x, y, hard]): [number, number, number] => [tidy((x + left - place.x) / place.unit), tidy((y + top - place.y) / place.unit), Math.round(hard * 100) / 100]);
    const kept = stroke.shape ? points : thinned(points);
    // It belongs to the words in its middle.
    const [xs, ys] = [stroke.points.map(([x]) => x), stroke.points.map(([, y]) => y)];
    const middle = (all: number[]) => (all.reduce((a, b) => Math.min(a, b)) + all.reduce((a, b) => Math.max(a, b))) / 2;
    const words = anchorAt(place.surface, middle(xs) + left, middle(ys) + top);
    const id = crypto.randomUUID();
    void act.setMarks([{ id, tab, on: place.on, removed: false, look: { ...words, ...stroke, size: tidy(stroke.size / place.unit), points: kept } }]);
    const drawn = around(stroke.points.map(([x, y]) => [x + left, y + top]));
    // Not after a dot or a small sign.
    if (Math.max(drawn.right - drawn.left, drawn.bottom - drawn.top) >= 30) soon.current = window.setTimeout(() => setLast({ id, drawn }), 400);
  };
  // Safari would scroll or magnify under the pen.
  useEffect(() => {
    const el = sheet.current!;
    const stop = (event: TouchEvent) => { if (event.touches.length < 2) event.preventDefault(); };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, []);
  return (
    <>
      <div ref={sheet} className={`easel ${tool}`} onPointerDown={down} onPointerMove={moved} onPointerUp={up} onPointerCancel={up} onClick={(event) => {
        event.stopPropagation();
        if (tool === "pin" || tool === "text") open(noteAt({ tab, marks, paint, world: world.current!, zoom: zoom() }, event, tool));
      }}><svg><path ref={line} /></svg></div>
      {last && marks.some((mark) => mark.id === last.id) && (
        <button type="button" className="askat" style={{ left: Math.max(8, Math.min(innerWidth - 84, last.drawn.right + 6)), top: Math.max(8, last.drawn.top - 12) }} title="Ask an agent about what you drew around"
          onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); forget(); open(askAt({ tab, marks, paint, world: world.current!, zoom: zoom() }, last.drawn)); }}><Icon name="chat" />Ask</button>
      )}
      <div className="tools paint" onPointerDown={(event) => event.stopPropagation()}><PaintBar tools={TOOLS} paint={paint} set={set} fingers undo={undo} redo={redo} done={done} /></div>
    </>
  );
}

/** The words of a comment or text, to write, change, ask or throw away. */
export function NoteWindow({ note, live, from, close, again, beside }: { note: OpenNote; /** As it is now, unless it is new or gone. */ live?: Mark; /** The answer that a question goes on from. */ from?: string; close(): void; /** Opens it again when it could not be stored. */ again: Open; /** Where the answer to it goes. */ beside: (mark: Mark, from: { x: number; y: number }) => { x: number; y: number } }) {
  const act = useCommands();
  const viewing = useViewing();
  const items = useItems();
  const { mark, fresh } = note;
  const look = mark.look as Note;
  const [text, setText] = useState(note.text ?? look.text);
  /** The stored words that these were written over. */
  const [before, setBefore] = useState(note.before ?? look.text);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pop = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const pin = look.kind === "pin";
  const write = (next: string) => {
    setText(next);
    setProblem(undefined);
    try { localStorage.setItem(keptAt(mark), JSON.stringify({ mark, text: next, before })); } catch {} // full: it is saved in a moment anyway
  };
  const stored = live && (live.look as Note).text;
  // Changed on another page while nothing was written here.
  useEffect(() => {
    if (stored === undefined || stored === before || text !== before) return;
    setText(stored);
    setBefore(stored);
  }, [stored, before, text]);
  /** False when another page changed the words meanwhile. Then both stand here, for the user to put together. */
  const mine = () => {
    if (stored === undefined || stored === before || stored === text.trim() || text === before) return true;
    setText(`${stored}\n\n${text}`);
    setBefore(stored);
    setProblem("This was changed on another page. Both texts are here now.");
    return false;
  };
  const save = (more?: Partial<Note>) => {
    const words = text.trim();
    const drop = () => localStorage.removeItem(keptAt(mark));
    if ((!words && fresh) || (text === before && !more)) return drop();
    const next: Mark = words ? { ...mark, look: { ...((live ?? mark).look as Note), text: words, ...more } } : { ...(live ?? mark), removed: true };
    void act.setMarks([next]).then((taken) => (taken ? drop() : again({ ...note, text, before })));
  };
  const leave = useRef(() => {});
  leave.current = () => {
    if (busy || !mine()) return;
    if (text.trim().length > 4000) return setProblem("This is too long. The most is 4000 letters.");
    save();
    close();
  };
  useEffect(() => {
    const away = (event: PointerEvent) => { if (!pop.current?.contains(event.target as Node)) leave.current(); };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, []);
  useLayoutEffect(() => {
    field.current!.style.height = "auto";
    field.current!.style.height = `${Math.min(220, field.current!.scrollHeight)}px`;
  }, [text]);
  const talk = mark.on && !items.has(mark.on);
  /** An answer that is still being written cannot be asked about yet. */
  const waits = talk && !from;
  const ask = async () => {
    const question = text.trim();
    if (!question || busy || waits || !mine()) return;
    setBusy(true);
    const id = crypto.randomUUID();
    const item = mark.on ? items.get(mark.on) : undefined;
    const where = [look.near ? quoted(look.near) : look.spot ? quoted(`The spot ${look.spot} of it`) : "", item ? sourced(item.title) : ""].filter(Boolean).join("\n");
    const at = beside(mark, note);
    const done = await act.branch({ id, questionId: `${id}-1`, tab: mark.tab, ...(item ? { question: `${where}\n\n${question}`, items: [item.id] } : { question, from: talk ? from : undefined, quote: talk ? look.near : undefined }) }, at);
    setBusy(false);
    if (!done) return;
    save({ asked: id });
    close();
  };
  const [left, top] = [Math.max(8, Math.min(innerWidth - 288, note.x + 6)), Math.max(8, Math.min(innerHeight - 170, note.y))];
  return (
    <form ref={pop} className="pop notepop" style={{ left, top }} aria-label={pin ? "Comment" : "Text"} onSubmit={(event) => { event.preventDefault(); leave.current(); }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") { event.preventDefault(); leave.current(); }
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.target === field.current) { event.preventDefault(); if (pin && (note.asking || event.metaKey || event.ctrlKey)) void ask(); else leave.current(); }
      }}>
      <textarea ref={field} name="comment" rows={1} autoFocus={!viewing} readOnly={viewing || busy} value={text} maxLength={4000} onChange={(event) => write(event.target.value)} placeholder={note.asking ? "Ask about this" : pin ? "Comment on this spot" : "Write here"} aria-label={pin ? "Comment on this spot" : "Text on the canvas"} />
      {pin && look.near && <p className="near" title={look.near}>{look.near}</p>}
      {problem && <p className="near" role="alert">{problem}</p>}
      <div className="acts">
        {pin && !viewing && !look.asked && <button type="button" className="main" disabled={busy || waits || !text.trim()} onClick={() => void ask()} title={waits ? "Wait until this answer has ended" : "Ask an agent about this spot, in a new conversation (Cmd or Ctrl Enter)"}><Icon name="chat" />Ask</button>}
        {look.asked && <button type="button" onClick={() => { act.select(look.asked!); leave.current(); }}><Icon name="chat" />Open the answer</button>}
        <span className="gap" />
        {!viewing && !fresh && <button type="button" className="ib" onClick={() => { localStorage.removeItem(keptAt(mark)); void act.setMarks([{ ...(live ?? mark), removed: true }]); close(); }} aria-label="Remove" title="Remove"><Icon name="trash" /></button>}
        <button type="submit" autoFocus={viewing}>{viewing ? "Close" : "Done"}</button>
      </div>
    </form>
  );
}
