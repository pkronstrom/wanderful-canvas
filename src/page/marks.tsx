import { type PointerEvent as ReactPointer, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Anchor, Drawn, Mark, NodeLayout, Note } from "../shared.ts";
import { useCommands, useViewing } from "./commands.ts";
import { useItems } from "./item.tsx";
import type { Rect } from "./layout.ts";
import { isShape, type Paint, PaintBar, type Tool } from "./paint-bar.tsx";
import { Icon } from "./parts.tsx";
import { quoted, sourced } from "./quote.ts";
import { hits, outline, pulled } from "./strokes.ts";

/** So wide is what grows with its box: a picture, a page or a sketch. Words keep their size, and what is drawn at them too. */
const WIDE = 1000;
/** Thin and thick on the canvas, for lines and for letters. */
const LINES = [3, 8];
const LETTERS = [16, 28];
const TOOLS: Tool[] = ["select", "pin", "pen", "line", "arrow", "rect", "ellipse", "text", "eraser"];
const BLOCKS = "li, p, h1, h2, h3, h4, h5, h6, blockquote, pre, tr";

/** What can be drawn on in a box: where its content starts on the screen, how much one step is, and the part that shows. */
type Surface = { el: Element; x: number; y: number; unit: number; view: DOMRect };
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
/** How much further down a mark is than where it was made, because its words moved. */
function movedBy({ near, down = 0, from = 0 }: Anchor, surface: Surface): number {
  const block = near && [...surface.el.querySelectorAll(BLOCKS)].find((one) => wordsOf(one) === near);
  if (!block) return 0;
  const box = block.getBoundingClientRect();
  return (box.top + box.height * down - surface.y) / surface.unit - from;
}
/** The words at a place on the screen. */
function anchorAt(surface: Surface | undefined, clientX: number, clientY: number): Anchor {
  const block = surface && document.elementsFromPoint(clientX, clientY).find((one) => surface.el.contains(one))?.closest(BLOCKS);
  if (!block || !surface.el.contains(block) || !wordsOf(block)) return {};
  const box = block.getBoundingClientRect();
  return { near: wordsOf(block), down: Math.max(0, Math.min(1, (clientY - box.top) / box.height)), from: (clientY - surface.y) / surface.unit };
}
const isNote = (look: Drawn | Note): look is Note => "kind" in look;
const linesOf = (note: Note) => note.text.split("\n");
function touches(look: Drawn | Note, x: number, y: number, reach: number): boolean {
  if (!isNote(look)) return hits(look, x, y, reach);
  if (look.kind === "pin") return Math.hypot(look.x - x, look.y - y) <= reach + 12;
  const lines = linesOf(look);
  return x > look.x - reach && x < look.x + Math.max(...lines.map((one) => one.length)) * look.size * 0.55 + reach && y > look.y - reach && y < look.y + lines.length * look.size * 1.3 + reach;
}

export type OpenNote = { mark: Mark; x: number; y: number; fresh?: boolean };
type Open = (note: OpenNote) => void;

/** The marks on one box, or on the canvas itself. */
function Group({ marks, numbers, node, rect, tick, zoom, open }: { marks: Mark[]; numbers: ReadonlyMap<string, number>; /** Without one: the canvas. */ node?: string; rect?: Rect; tick: number; zoom: () => number; open: Open }) {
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
      moved: Object.fromEntries(marks.flatMap(({ id, look }) => (look.near ? [[id, movedBy(look, surface)]] : []))),
    };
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
    box.addEventListener("load", look, true);
    return () => { cancelAnimationFrame(frame); words.disconnect(); box.removeEventListener("load", look, true); };
  }, [node]);
  const place = node ? at : { left: 0, top: 0, w: 1, h: 1, x: 0, y: 0, unit: 1, moved: {} as Record<string, number> };
  const show = (mark: Mark) => (event: React.MouseEvent) => {
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    open({ mark, x: box.right, y: box.top });
  };
  return (
    <div ref={layer} className="drawn" style={{ left: (rect?.x ?? 0) + (place?.left ?? 0), top: (rect?.y ?? 0) + (place?.top ?? 0), width: place?.w ?? 0, height: place?.h ?? 0 }}>
      {place && <svg className={node ? "" : "all"}><g transform={`translate(${place.x} ${place.y}) scale(${place.unit})`}>
        {marks.map((mark) => isNote(mark.look)
          ? mark.look.kind === "text" && <text key={mark.id} data-mark={mark.id} x={mark.look.x} y={mark.look.y + (place.moved[mark.id] ?? 0)} fill={mark.look.colour} fontSize={mark.look.size} onPointerDown={(event) => event.stopPropagation()} onClick={show(mark)}>
              {linesOf(mark.look).map((line, i) => <tspan key={i} x={(mark.look as Note).x} dy={i ? "1.3em" : "1em"}>{line || " "}</tspan>)}</text>
          : <path key={mark.id} transform={`translate(0 ${place.moved[mark.id] ?? 0})`} fill={mark.look.colour} d={outline(mark.look)} />)}
      </g></svg>}
      {place && marks.map((mark) => {
        if (!isNote(mark.look) || mark.look.kind !== "pin") return null;
        const [x, y] = [place.x + mark.look.x * place.unit, place.y + (mark.look.y + (place.moved[mark.id] ?? 0)) * place.unit];
        if (node && (x < -4 || y < -4 || x > place.w + 4 || y > place.h + 4)) return null;
        return <button key={mark.id} type="button" className="pinned" data-mark={mark.id} style={{ left: x, top: y, background: mark.look.colour }} onPointerDown={(event) => event.stopPropagation()} onClick={show(mark)} title={mark.look.text} aria-label={`Comment ${numbers.get(mark.id)}: ${mark.look.text}`}>{numbers.get(mark.id)}</button>;
      })}
    </div>
  );
}

/** Everything that was drawn and written on this canvas. It lies over the boxes, and only comments and words take the pointer. */
export function Marks({ marks, rects, tick, zoom, open }: { marks: Mark[]; rects: ReadonlyMap<string, Rect>; tick: number; zoom: () => number; open: Open }) {
  const numbers = new Map(marks.filter(({ look }) => isNote(look) && look.kind === "pin").map((mark, i) => [mark.id, i + 1]));
  const groups = Map.groupBy(marks, (mark) => mark.on ?? "");
  return [...groups].map(([node, some]) => (node && !rects.has(node) ? null : <Group key={node} marks={some} numbers={numbers} node={node || undefined} rect={rects.get(node)} tick={tick} zoom={zoom} open={open} />));
}

type Under = { on?: string; x: number; y: number; unit: number; /** One step of the canvas on the screen. */ z: number; node?: Element; surface?: Surface };

/** While something is drawn: takes the pointer over the whole map, and shows the bar. */
export function Painter({ tab, marks, paint, set, world, zoom, open, undo, redo, done }: {
  tab: string; marks: Mark[]; paint: Paint; set(paint: Paint): void; world: RefObject<HTMLDivElement | null>; zoom: () => number; open: Open; undo?: () => void; redo?: () => void; done(): void;
}) {
  const act = useCommands();
  const line = useRef<SVGPathElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const drawing = useRef<{ pointer: number; under: Under; stroke?: Drawn; gone: Set<string> }>(undefined);
  const { tool, colour, thick } = paint;
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector(".notepop, dialog[open]")) return;
      event.preventDefault();
      event.stopPropagation();
      done();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [done]);

  /** What is under the pointer: the content of a box, or the canvas. */
  const under = ({ clientX, clientY }: { clientX: number; clientY: number }): Under => {
    const z = zoom();
    const node = document.elementsFromPoint(clientX, clientY).map((one) => one.closest("[data-node]")).find((one) => one && world.current!.contains(one));
    const surface = node && !node.matches(".draft") ? surfaceOf(node) : undefined;
    if (surface && clientX >= surface.view.left && clientX <= surface.view.right && clientY >= surface.view.top && clientY <= surface.view.bottom)
      return { on: (node as HTMLElement).dataset.node, x: surface.x, y: surface.y, unit: surface.unit, z, node: node!, surface };
    const { left, top } = world.current!.getBoundingClientRect();
    return { x: left, y: top, unit: z, z };
  };
  const inside = ({ x, y, unit }: Under, event: { clientX: number; clientY: number }): [number, number] => [(event.clientX - x) / unit, (event.clientY - y) / unit];
  const erase = (event: ReactPointer) => {
    const [mine, place] = [drawing.current!, under(event)];
    const all: Under[] = place.on ? [place, { ...place, on: undefined, ...(({ left, top }) => ({ x: left, y: top }))(world.current!.getBoundingClientRect()), unit: place.z }] : [place];
    const hit = marks.filter((mark) => {
      const spot = all.find((one) => one.on === mark.on);
      if (!spot || mine.gone.has(mark.id)) return false;
      const [x, y] = inside(spot, event);
      return touches(mark.look, x, y - (spot.surface ? movedBy(mark.look, spot.surface) : 0), (8 * spot.z) / spot.unit);
    });
    for (const { id } of hit) mine.gone.add(id);
    if (hit.length) act.setMarks(hit.map((mark) => ({ ...mark, removed: true })));
  };
  /** A comment, with what is at that spot. */
  const noted = (event: ReactPointer, kind: Note["kind"]) => {
    // One that is there already is opened.
    const there = document.elementsFromPoint(event.clientX, event.clientY).find((one) => one.closest("[data-mark]"))?.closest<HTMLElement>("[data-mark]");
    const known = there && marks.find((mark) => mark.id === there.dataset.mark);
    if (known) return open({ mark: known, x: event.clientX + 12, y: event.clientY });
    const place = under(event);
    const [x, y] = inside(place, event);
    const found = place.surface && document.elementsFromPoint(event.clientX, event.clientY).find((one) => place.surface!.el.contains(one));
    const words = anchorAt(place.surface, event.clientX, event.clientY);
    const part = (value: number) => `${Math.round(Math.max(0, Math.min(1, value)) * 100)} %`;
    const { view } = place.surface ?? {};
    const look: Note = {
      kind, x, y, colour, size: (LETTERS[thick ? 1 : 0]! * place.z) / place.unit, text: "",
      ...(words.near ? words : view ? { spot: `${part((event.clientX - view.left) / view.width)} from the left and ${part((event.clientY - view.top) / view.height)} from the top` } : {}),
      ...(place.node ? { exchange: found?.closest<HTMLElement>("[data-answer]")?.dataset.answer ?? [...place.node.querySelectorAll<HTMLElement>("[data-answer]")].at(-1)?.dataset.answer } : {}),
    };
    open({ mark: { id: crypto.randomUUID(), tab, on: place.on, look, removed: false }, x: event.clientX + 12, y: event.clientY, fresh: true });
  };
  const local = (event: { clientX: number; clientY: number }): [number, number] => {
    const { left, top } = sheet.current!.getBoundingClientRect();
    return [event.clientX - left, event.clientY - top];
  };
  const down = (event: ReactPointer) => {
    // Two fingers move the map.
    if (!event.isPrimary) { drawing.current = undefined; line.current!.setAttribute("d", ""); return; }
    if (event.button !== 0 && event.button !== 5) return;
    event.stopPropagation();
    if (tool === "pin" || tool === "text") return;
    sheet.current!.setPointerCapture(event.pointerId);
    drawing.current = { pointer: event.pointerId, under: under(event), gone: new Set() };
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
    else for (const one of event.nativeEvent.getCoalescedEvents?.() ?? [event.nativeEvent]) stroke.points.push([...local(one), one.pressure || 0.5]);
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
    // Points on the same spot say nothing.
    const kept = stroke.shape ? points : points.filter((one, i) => i === 0 || Math.hypot(one[0] - points[i - 1]![0], one[1] - points[i - 1]![1]) >= 0.3).slice(0, 4000);
    // It belongs to the words in its middle.
    const [xs, ys] = [stroke.points.map(([x]) => x), stroke.points.map(([, y]) => y)];
    const middle = (all: number[]) => (all.reduce((a, b) => Math.min(a, b)) + all.reduce((a, b) => Math.max(a, b))) / 2;
    const words = anchorAt(place.surface, middle(xs) + left, middle(ys) + top);
    act.setMarks([{ id: crypto.randomUUID(), tab, on: place.on, removed: false, look: { ...words, ...stroke, size: tidy(stroke.size / place.unit), points: kept } }]);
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
        if (tool === "pin" || tool === "text") noted(event as unknown as ReactPointer, tool);
      }}><svg><path ref={line} /></svg></div>
      <div className="tools paint" onPointerDown={(event) => event.stopPropagation()}><PaintBar tools={TOOLS} paint={paint} set={set} undo={undo} redo={redo} done={done} /></div>
    </>
  );
}

/** The words of a comment or text, to write, change, ask or throw away. */
export function NoteWindow({ note, close, beside }: { note: OpenNote; close(): void; /** Where a new conversation about this box goes. */ beside: (box?: string) => NodeLayout | undefined }) {
  const act = useCommands();
  const viewing = useViewing();
  const items = useItems();
  const { mark, fresh } = note;
  const look = mark.look as Note;
  const [text, setText] = useState(look.text);
  const [busy, setBusy] = useState(false);
  const pop = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const pin = look.kind === "pin";
  const save = (more?: Partial<Note>) => {
    const words = text.trim();
    if (viewing || (!words && fresh)) return;
    if (!words) return act.setMarks([{ ...mark, removed: true }]);
    if (words !== look.text || more) act.setMarks([{ ...mark, look: { ...look, text: words, ...more } }]);
  };
  const leave = useRef(() => {});
  leave.current = () => { if (busy) return; save(); close(); };
  useEffect(() => {
    const away = (event: PointerEvent) => { if (!pop.current?.contains(event.target as Node)) leave.current(); };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, []);
  useLayoutEffect(() => {
    field.current!.style.height = "auto";
    field.current!.style.height = `${Math.min(220, field.current!.scrollHeight)}px`;
  }, [text]);
  const ask = async () => {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    const id = crypto.randomUUID();
    const item = mark.on ? items.get(mark.on) : undefined;
    const where = [look.near ? quoted(look.near) : look.spot ? quoted(`The spot ${look.spot} of it`) : "", item ? sourced(item.title) : ""].filter(Boolean).join("\n");
    const at = beside(mark.on);
    const done = await act.branch({ id, questionId: `${id}-1`, tab: mark.tab, ...(item ? { question: `${where}\n\n${question}`, items: [item.id] } : { question, from: look.exchange, quote: look.exchange && look.near }) }, at?.x !== undefined && at.y !== undefined ? { x: at.x, y: at.y } : undefined);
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
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.target === field.current) { event.preventDefault(); if (pin && (event.metaKey || event.ctrlKey)) void ask(); else leave.current(); }
      }}>
      <textarea ref={field} name="comment" rows={1} autoFocus={!viewing} readOnly={viewing} value={text} maxLength={4000} onChange={(event) => setText(event.target.value)} placeholder={pin ? "Comment on this spot" : "Write here"} aria-label={pin ? "Comment on this spot" : "Text on the canvas"} />
      {pin && look.near && <p className="near" title={look.near}>{look.near}</p>}
      <div className="acts">
        {pin && !viewing && !look.asked && <button type="button" disabled={busy || !text.trim()} onClick={() => void ask()} title="Ask an agent about this spot, in a new conversation (Cmd or Ctrl Enter)"><Icon name="chat" />Ask</button>}
        {look.asked && <button type="button" onClick={() => { act.select(look.asked!); leave.current(); }}><Icon name="chat" />Open the answer</button>}
        <span className="gap" />
        {!viewing && !fresh && <button type="button" className="ib" onClick={() => { act.setMarks([{ ...mark, removed: true }]); close(); }} aria-label="Remove" title="Remove"><Icon name="trash" /></button>}
        <button type="submit">{viewing ? "Close" : "Done"}</button>
      </div>
    </form>
  );
}
