import { type PointerEvent as ReactPointer, useCallback, useEffect, useRef, useState } from "react";
import type { Item } from "../shared.ts";
import { bytesOf } from "./api.ts";
import { useCommands, useViewing } from "./commands.ts";
import type { Made } from "./incoming.ts";
import { Icon } from "./parts.tsx";
import { COLOURS, hits, join, outline, PAPER, readSvg, SIZES, type Stroke, toSvg } from "./strokes.ts";

export const isSketch = (item: Item) => item.kind === "image" && item.text === "sketch";
/** How long the pen rests before what was drawn is saved. */
const REST = 900;

async function filesOf(strokes: readonly Stroke[]): Promise<{ file: Blob; small: Blob }> {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [PAPER.w, PAPER.h];
  const draw = canvas.getContext("2d")!;
  draw.fillStyle = "#fff";
  draw.fillRect(0, 0, PAPER.w, PAPER.h);
  for (const one of strokes) {
    draw.fillStyle = one.colour;
    draw.fill(new Path2D(outline(one)));
  }
  const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!small) throw new Error("This sketch could not be saved.");
  return { file: new Blob([toSvg(strokes)], { type: "image/svg+xml" }), small };
}
export const newSketch = async (number: number): Promise<Made> => ({ kind: "image", text: "sketch", name: `Sketch ${number}.svg`, ...(await filesOf([])) });

type Kept = { before: Stroke[]; mine: Stroke[] };
const keptAt = (id: string) => `sketch:${id}`;
const kept = (id: string): Kept | undefined => {
  try {
    return JSON.parse(localStorage.getItem(keptAt(id)) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
};
/** Once a pen was used, fingers move the page and only the pen draws. */
const PEN = "pen-seen";

/** Paper to draw on. On the map, fingers still move the map. `large`: over the whole page, where a finger draws too when there is no pen. */
export function Sketch({ item, active, large }: { item: Item; active: boolean; large?: boolean }) {
  const act = useCommands();
  const viewing = useViewing();
  const [strokes, setStrokes] = useState<Stroke[]>();
  const [failed, setFailed] = useState(false);
  const [colour, setColour] = useState(COLOURS[0]!);
  const [size, setSize] = useState(SIZES[0]!);
  const [erasing, setErasing] = useState(false);
  const [past, setPast] = useState<{ done: Stroke[][]; undone: Stroke[][] }>({ done: [], undone: [] });
  /** What the file holds, as far as we know, and its hash. */
  const base = useRef<{ hash: string; strokes: Stroke[] }>(undefined);
  const now = useRef<Stroke[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saving = useRef(false);
  const id = item.id;
  const hash = item.file!.hash;

  const same = (a: readonly Stroke[], b: readonly Stroke[]) => a.length === b.length && a.every((one, i) => one.id === b[i]!.id);
  const show = (next: Stroke[]) => {
    now.current = next;
    setStrokes(next);
  };
  const save = useCallback(async () => {
    clearTimeout(timer.current);
    const from = base.current;
    const mine = now.current;
    if (!from || saving.current || same(from.strokes, mine)) return;
    saving.current = true;
    const saved = await filesOf(mine).then((files) => act.saveSketch(id, files, from.hash), () => undefined);
    saving.current = false;
    if (!saved) return; // drawn elsewhere meanwhile, which arrives by itself, or shown as an error. The words of it are kept here.
    base.current = { hash: saved, strokes: mine };
    if (same(now.current, mine)) localStorage.removeItem(keptAt(id));
    else timer.current = setTimeout(() => void save(), REST);
  }, [act, id]);

  useEffect(() => {
    if (base.current?.hash === hash) return;
    let gone = false;
    bytesOf(hash).then((bytes) => {
      if (gone || base.current?.hash === hash) return;
      const theirs = readSvg(new TextDecoder().decode(bytes));
      // What was drawn just before the page was closed is still here.
      const open = base.current ? { before: base.current.strokes, mine: now.current } : kept(id);
      base.current = { hash, strokes: theirs };
      const next = open ? join(open.before, open.mine, theirs) : theirs;
      show(next);
      // Undo takes back only what was drawn here.
      if (open) {
        // Our own save can come back this way too, and what was drawn here is no news to the steps before it.
        const had = new Set(open.before.map((one) => one.id)), mine = new Set(open.mine.map((one) => one.id));
        const others = theirs.filter((one) => had.has(one.id) || !mine.has(one.id));
        const joined = (one: Stroke[]) => join(open.before, one, others);
        setPast(({ done, undone }) => ({ done: done.map(joined), undone: undone.map(joined) }));
        if (drawing.current) drawing.current.before = joined(drawing.current.before);
      }
      if (!same(next, theirs)) timer.current = setTimeout(() => void save(), REST);
    }, () => !gone && !base.current && setFailed(true));
    return () => void (gone = true);
  }, [hash, id, save]);
  useEffect(() => {
    const leave = () => void save();
    addEventListener("pagehide", leave);
    return () => {
      removeEventListener("pagehide", leave);
      leave();
    };
  }, [save]);

  const change = (next: Stroke[], remember = true) => {
    const was = now.current;
    if (remember) setPast(({ done }) => ({ done: [...done.slice(-99), was], undone: [] }));
    show(next);
    try {
      localStorage.setItem(keptAt(id), JSON.stringify({ before: base.current!.strokes, mine: next } satisfies Kept));
    } catch {} // full: it is saved in a moment anyway
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), REST);
  };
  const step = (back: boolean) => {
    const from = back ? past.done : past.undone;
    const next = from.at(-1);
    if (!next) return;
    setPast(back ? { done: past.done.slice(0, -1), undone: [...past.undone, now.current] } : { done: [...past.done, now.current], undone: past.undone.slice(0, -1) });
    change(next, false);
  };

  // ---- drawing. The line under the pen is changed in place, so it keeps up.
  const paper = useRef<SVGSVGElement>(null);
  const line = useRef<SVGPathElement>(null);
  const drawing = useRef<{ pointer: number; stroke?: Stroke; before: Stroke[] }>(undefined);
  const at = (event: { clientX: number; clientY: number }): [number, number] => {
    const box = paper.current!.getBoundingClientRect();
    const scale = Math.min(box.width / PAPER.w, box.height / PAPER.h);
    return [(event.clientX - box.left - (box.width - PAPER.w * scale) / 2) / scale, (event.clientY - box.top - (box.height - PAPER.h * scale) / 2) / scale];
  };
  const draws = (event: ReactPointer) => {
    if (viewing) return false;
    if (event.pointerType === "pen") return true;
    if (event.pointerType === "mouse") return event.button === 0 && active;
    return !!large && !localStorage.getItem(PEN);
  };
  const erase = (event: ReactPointer) => {
    const [x, y] = at(event);
    const left = now.current.filter((one) => !hits(one, x, y, 10));
    if (left.length !== now.current.length) show(left);
  };
  const down = (event: ReactPointer) => {
    if (!strokes || !draws(event)) return;
    // The pen takes over from a hand that came down first.
    if (drawing.current && event.pointerType !== "pen") return;
    event.stopPropagation();
    if (event.pointerType === "pen") localStorage.setItem(PEN, "yes");
    paper.current!.setPointerCapture(event.pointerId);
    paper.current!.focus({ preventScroll: true });
    drawing.current = { pointer: event.pointerId, before: now.current };
    // The button at the end of some pens is 5.
    if (erasing || event.button === 5) return erase(event);
    drawing.current.stroke = { id: crypto.randomUUID().slice(0, 13), colour, size, points: [[...at(event), event.pressure || 0.5]], even: event.pointerType !== "pen" };
    line.current!.setAttribute("fill", colour);
    line.current!.setAttribute("d", outline(drawing.current.stroke, false));
  };
  const moved = (event: ReactPointer) => {
    const { current: mine } = drawing;
    if (mine?.pointer !== event.pointerId) return;
    event.stopPropagation();
    if (!mine.stroke) return erase(event);
    // Everything the pen did since the last frame, not only where it is now.
    const all = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const one of all.length ? all : [event.nativeEvent]) mine.stroke.points.push([...at(one), one.pressure || 0.5]);
    line.current!.setAttribute("d", outline(mine.stroke, false));
  };
  const up = (event: ReactPointer) => {
    const { current: mine } = drawing;
    if (mine?.pointer !== event.pointerId) return;
    event.stopPropagation();
    drawing.current = undefined;
    line.current!.setAttribute("d", "");
    const next = mine.stroke ? [...now.current, mine.stroke] : now.current;
    if (same(next, mine.before)) return;
    now.current = mine.before;
    change(next);
  };
  // Safari would scroll, select or magnify under the pen.
  const ready = !!strokes;
  useEffect(() => {
    const el = paper.current;
    if (!el) return;
    const stop = (event: TouchEvent) => {
      if (large || [...event.changedTouches].some((one) => (one as Touch & { touchType?: string }).touchType === "stylus")) event.preventDefault();
    };
    el.addEventListener("touchstart", stop, { passive: false });
    el.addEventListener("touchmove", stop, { passive: false });
    return () => {
      el.removeEventListener("touchstart", stop);
      el.removeEventListener("touchmove", stop);
    };
  }, [large, ready]);

  if (failed) return <p className="what">This sketch could not be loaded.</p>;
  if (!strokes) return <p className="what">Loading…</p>;
  return (
    <div className={`sk ${large ? "large" : ""}`} onKeyDown={(event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") { event.preventDefault(); event.stopPropagation(); if (!viewing) step(!event.shiftKey); }
    }}>
      <svg ref={paper} className={erasing ? "erasing" : ""} viewBox={`0 0 ${PAPER.w} ${PAPER.h}`} tabIndex={0} role="img" aria-label={`${item.title}, a sketch. Draw on it with a pen or the mouse`}
        onPointerDown={down} onPointerMove={moved} onPointerUp={up} onPointerCancel={up}>
        <rect width={PAPER.w} height={PAPER.h} fill="#fff" />
        {strokes.map((one) => <Line key={one.id} stroke={one} />)}
        <path ref={line} />
      </svg>
      {(active || large) && !viewing && (
        <div className="skt" role="toolbar" aria-label="Drawing" onClick={(event) => { if (event.detail) paper.current?.focus({ preventScroll: true }); }}>
          {COLOURS.map((one, i) => <button key={one} className="dot" aria-pressed={!erasing && one === colour} aria-label={["Black", "Red", "Blue", "Green"][i]} title={["Black", "Red", "Blue", "Green"][i]} onClick={() => { setColour(one); setErasing(false); }}><i style={{ background: one }} /></button>)}
          <span className="gap" />
          {SIZES.map((one, i) => <button key={one} className="dot" aria-pressed={one === size} aria-label={["Thin", "Thick"][i]} title={["Thin", "Thick"][i]} onClick={() => { setSize(one); setErasing(false); }}><i className="nib" style={{ width: 5 + i * 6, height: 5 + i * 6 }} /></button>)}
          <button aria-pressed={erasing} onClick={() => setErasing(!erasing)} title="Eraser" aria-label="Eraser"><Icon name="eraser" /></button>
          <span className="gap" />
          <button disabled={!past.done.length} onClick={() => step(true)} aria-label="Undo in this sketch" title="Undo"><Icon name="undo" /></button>
          <button className="redo" disabled={!past.undone.length} onClick={() => step(false)} aria-label="Redo in this sketch" title="Redo"><Icon name="undo" /></button>
        </div>
      )}
    </div>
  );
}

function Line({ stroke }: { stroke: Stroke }) {
  const drawn = useRef<{ stroke: Stroke; path: string }>(undefined);
  if (drawn.current?.stroke !== stroke) drawn.current = { stroke, path: outline(stroke) };
  return <path fill={stroke.colour} d={drawn.current!.path} />;
}
