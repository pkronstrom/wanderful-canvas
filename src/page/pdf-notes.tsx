import { type PointerEvent as ReactPointer, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { both, changed, type Drawing, type NotesChange, type PdfNote } from "../pdf-notes.ts";
import type { Item } from "../shared.ts";
import { messageOf, pdfNotes, savePdfNotes } from "./api.ts";
import { useCommands } from "./commands.ts";
import { fingersDraw, isShape, type Paint, penSeen, type Tool } from "./paint-bar.tsx";
import { Icon } from "./parts.tsx";
import { besideBox } from "./passage.tsx";
import { QuickBox } from "./quick-box.tsx";
import { quoted, sourced } from "./quote.ts";
import { hits, outline, pulled, thinned } from "./strokes.ts";

export const TOOLS: Tool[] = ["select", "pin", "pen", "line", "arrow", "rect", "ellipse", "eraser"];
export const HIGHLIGHTS: [colour: string, name: string][] = [["#ffd400", "yellow"], ["#7ddf64", "green"], ["#5bb8ff", "blue"], ["#ff8fbf", "pink"]];
/** Thin and thick, in points of the page. */
const NIBS = [1.5, 4];
/** How long the notes rest before they are saved, and how long until the next try. */
const REST = 700;
const AGAIN = 5000;

/** `swipe`: changes with the same one are undone together. `silent`: not a step to undo. */
type How = { swipe?: string; silent?: boolean };
type Change = (change: NotesChange, how?: How) => void;
/** What a page needs to show its notes and to take new ones. `paint`: what is drawn with, if anything. */
export type Layer = { paint?: Paint; change: Change; open: (note: PdfNote, x: number, y: number, fresh?: boolean) => void };
/** A new comment is not in the file before something is written. */
export type Writing = { note: PdfNote; x: number; y: number };
export const topOf = (note: PdfNote) => (note.kind === "highlight" ? note.rects[0]![1] : note.kind === "comment" ? note.y : Math.min(...note.points.map(([, y]) => y)));

const keptAt = (id: string) => `pdf-notes:${id}`;
function kept(id: string): NotesChange | undefined {
  try { return JSON.parse(localStorage.getItem(keptAt(id)) ?? "null") ?? undefined; } catch { return undefined; }
}

type Step = { swipe?: string; before: Map<string, PdfNote | undefined>; after: Map<string, PdfNote | undefined> };
const changeTo = (notes: Map<string, PdfNote | undefined>): NotesChange => ({ put: [...notes.values()].filter((one) => !!one), drop: [...notes].filter(([, one]) => !one).map(([id]) => id) });

/** The notes in the file beside a PDF. Only what was changed here is sent, so two people can write on the same PDF. */
export function usePdfNotes(item: Item, viewing: boolean) {
  const { id, layer } = item;
  const hash = item.file!.hash;
  const [file, setFile] = useState<{ notes: PdfNote[]; pdf?: string }>();
  const [problem, setProblem] = useState<string>();
  const [past, setPast] = useState<{ done: Step[]; undone: Step[] }>({ done: [], undone: [] });
  const steps = useRef(past);
  const now = useRef<typeof file>(undefined);
  const saved = useRef<string>(undefined);
  const waiting = useRef(kept(id));
  const sending = useRef<NotesChange>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const gone = useRef(false);

  const show = (next: NonNullable<typeof file>) => { now.current = next; setFile(next); };
  const remember = (next: typeof past) => { steps.current = next; setPast(next); };
  const keep = useCallback(() => {
    const open = sending.current ? both(sending.current, waiting.current ?? {}) : waiting.current;
    try {
      if (open) localStorage.setItem(keptAt(id), JSON.stringify(open));
      else localStorage.removeItem(keptAt(id));
    } catch {} // full: it is saved in a moment anyway
  }, [id]);
  const save = useCallback(async () => {
    clearTimeout(timer.current);
    if (!now.current || !waiting.current || sending.current) return;
    sending.current = waiting.current;
    waiting.current = undefined;
    let next = REST;
    try {
      saved.current = (await savePdfNotes(id, sending.current)).hash;
      setProblem(undefined);
    } catch (error) {
      setProblem(`Not saved yet: ${messageOf(error)}`);
      waiting.current = both(sending.current, waiting.current ?? {});
      next = AGAIN;
    }
    sending.current = undefined;
    keep();
    if (waiting.current && !gone.current) timer.current = setTimeout(() => void save(), next);
  }, [id, keep]);

  useEffect(() => {
    if (now.current && layer === saved.current) return;
    let old = false;
    pdfNotes(id).then((found) => {
      if (old) return;
      saved.current = found.hash;
      const mine = both(sending.current, waiting.current ?? {});
      show({ notes: changed(found.notes, mine), pdf: mine.pdf ?? found.pdf });
      setProblem(undefined);
      if (waiting.current && !viewing) timer.current = setTimeout(() => void save(), REST);
    }, (error) => !old && setProblem(messageOf(error)));
    return () => void (old = true);
  }, [id, layer, save, viewing]);
  useEffect(() => {
    gone.current = false;
    const leave = () => void save();
    addEventListener("pagehide", leave);
    return () => { gone.current = true; removeEventListener("pagehide", leave); leave(); };
  }, [save]);

  const apply = useCallback((change: NotesChange) => {
    const { notes, pdf } = now.current!;
    // The places are for this PDF, unless there are some for an earlier one that still have to be looked up.
    const next = { ...change, pdf: change.pdf ?? (pdf ? undefined : hash) };
    show({ notes: changed(notes, next), pdf: next.pdf ?? pdf });
    waiting.current = both(waiting.current, next);
    keep();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), REST);
  }, [hash, keep, save]);
  const change = useCallback<Change>((next, { swipe, silent } = {}) => {
    if (!now.current) return;
    if (!silent) {
      const had = new Map(now.current.notes.map((one) => [one.id, one]));
      const { done } = steps.current;
      const last = swipe && done.at(-1)?.swipe === swipe ? done.at(-1)! : undefined;
      const step: Step = { swipe, before: new Map(last?.before), after: new Map(last?.after) };
      const touched: [string, PdfNote | undefined][] = [...(next.drop ?? []).map((id) => [id, undefined] as [string, undefined]), ...(next.put ?? []).map((one) => [one.id, one] as [string, PdfNote])];
      for (const [id, one] of touched) {
        if (!step.before.has(id)) step.before.set(id, had.get(id));
        step.after.set(id, one);
      }
      remember({ done: [...(last ? done.slice(0, -1) : done).slice(-99), step], undone: [] });
    }
    apply(next);
  }, [apply]);
  const step = useCallback((back: boolean) => {
    const { done, undone } = steps.current;
    const one = (back ? done : undone).at(-1);
    if (!one) return;
    remember(back ? { done: done.slice(0, -1), undone: [...undone, one] } : { done: [...done, one], undone: undone.slice(0, -1) });
    apply(changeTo(back ? one.before : one.after));
  }, [apply]);
  return { notes: file?.notes, pdf: file?.pdf, problem, change, step, canUndo: past.done.length > 0, canRedo: past.undone.length > 0 };
}

/** What is marked and drawn on a page, between its picture and its words. */
export function Drawings({ notes, size }: { notes?: PdfNote[]; size: { w: number; h: number } }) {
  const drawings = useMemo(() => (notes ?? []).filter((one) => one.kind === "drawing").map((one) => ({ id: one.id, colour: one.colour, path: outline(one) })), [notes]);
  if (!notes?.length) return null;
  return (
    <svg className="pdm" viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true">
      {notes.flatMap((one) => (one.kind === "highlight" ? one.rects.map(([x, y, width, height], i) => <rect key={`${one.id} ${i}`} className="hi" {...{ x, y, width, height }} fill={one.colour} />) : []))}
      {drawings.map((one) => <path key={one.id} fill={one.colour} d={one.path} />)}
    </svg>
  );
}

/** The notes on the first page, in the box. Words that were asked about lead to the answer, and its line starts there. */
export function OnFirst({ notes, size, open }: { notes: PdfNote[]; size: { w: number; h: number }; open: () => void }) {
  const act = useCommands();
  const part = (value: number, of: number) => `${(value / of) * 100}%`;
  return (
    <div className="pd1" style={{ aspectRatio: `${size.w} / ${size.h}` }}>
      <Drawings notes={notes} size={size} />
      {notes.map((one) => {
        if (one.kind === "drawing") return null;
        const { asked } = one;
        if (one.kind === "highlight" && asked)
          return one.rects.map(([x, y, w, h], i) => <button key={`${one.id} ${i}`} type="button" className="as" data-asked={asked} tabIndex={i ? -1 : 0} style={{ left: part(x, size.w), top: part(y, size.h), width: part(w, size.w), height: part(h, size.h) }} title={one.text} aria-label={`Open the answer: ${one.text ?? one.quote}`} onClick={() => act.select(asked)} />);
        if (one.kind === "highlight" && !one.text) return null;
        const [x, y] = one.kind === "comment" ? [one.x, one.y] : [one.rects.at(-1)![0] + one.rects.at(-1)![2], one.rects.at(-1)![1] + 4];
        return <button key={one.id} type="button" className="cm1" data-asked={asked} style={{ left: `min(${part(x, size.w)}, 100% - 16px)`, top: `max(16px, ${part(y, size.h)})` }} title={one.text} aria-label={`Comment: ${one.text ?? ""}`} onClick={() => (asked ? act.select(asked) : open())}><Icon name="chat" /></button>;
      })}
    </div>
  );
}

/** Over the words of a page: its comments, and the paper while something is drawn. */
export function Over({ page, notes = [], size, scale, layer: { paint, change, open } }: { page: number; notes?: PdfNote[]; size: { w: number; h: number }; scale: number; layer: Layer }) {
  const root = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const drawing = useRef<{ pointer: number; touch: boolean; swipe: string; stroke?: Drawing }>(undefined);
  const tool = paint?.tool ?? "select";
  const on = tool !== "select";
  const draws = on && tool !== "pin";
  const at = (event: { clientX: number; clientY: number }): [number, number] => {
    const box = root.current!.getBoundingClientRect();
    return [Math.max(0, Math.min(size.w, (event.clientX - box.left) / scale)), Math.max(0, Math.min(size.h, (event.clientY - box.top) / scale))];
  };
  const erase = (event: ReactPointer) => {
    const [x, y] = at(event);
    const drop = notes.filter((one) => one.kind === "drawing" && hits(one, x, y, 6 / scale)).map((one) => one.id);
    if (drop.length) change({ drop }, { swipe: drawing.current!.swipe });
  };
  const show = (path: string) => line.current!.setAttribute("d", path);
  const down = (event: ReactPointer) => {
    if (!draws || !paint) return;
    const touch = event.pointerType === "touch";
    // A second finger: the two of them move or zoom the page.
    if (drawing.current?.touch && touch) { drawing.current = undefined; return show(""); }
    if ((touch && !fingersDraw()) || (event.pointerType === "mouse" && event.button !== 0) || (drawing.current && event.pointerType !== "pen")) return;
    if (event.pointerType === "pen") penSeen();
    root.current!.setPointerCapture(event.pointerId);
    drawing.current = { pointer: event.pointerId, touch, swipe: crypto.randomUUID() };
    // The button at the end of some pens is 5.
    if (tool === "eraser" || event.button === 5) return erase(event);
    drawing.current.stroke = {
      id: crypto.randomUUID(), kind: "drawing", page, at: new Date().toISOString(), colour: paint.colour, size: NIBS[paint.thick ? 1 : 0]!, points: [[...at(event), event.pressure || 0.5]],
      ...(isShape(tool) ? { shape: tool } : { even: event.pointerType !== "pen" }),
    };
    line.current!.setAttribute("fill", paint.colour);
    show(outline(drawing.current.stroke, false));
  };
  const moved = (event: ReactPointer) => {
    const { current: mine } = drawing;
    if (mine?.pointer !== event.pointerId) return;
    const { stroke } = mine;
    if (!stroke) return erase(event);
    if (stroke.shape) stroke.points = [stroke.points[0]!, [...pulled(stroke, at(event), event.shiftKey), 0.5]];
    else {
      const all = event.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const one of all.length ? all : [event.nativeEvent]) stroke.points.push([...at(one), one.pressure || 0.5]);
    }
    show(outline(stroke, !!stroke.shape));
  };
  const up = (event: ReactPointer) => {
    const { current: mine } = drawing;
    if (mine?.pointer !== event.pointerId) return;
    drawing.current = undefined;
    show("");
    // A click makes a dot with the pen, but no shape. The page took a cancelled finger to scroll.
    if (!mine.stroke || event.type === "pointercancel" || (mine.stroke.shape && mine.stroke.points.length < 2)) return;
    change({ put: [{ ...mine.stroke, points: mine.stroke.shape ? mine.stroke.points : thinned(mine.stroke.points) }] });
  };
  // Safari would scroll, select or magnify under the pen.
  useEffect(() => {
    const el = root.current!;
    if (!draws) return;
    const stop = (event: TouchEvent) => {
      if ((fingersDraw() && event.touches.length === 1) || [...event.changedTouches].some((one) => (one as Touch & { touchType?: string }).touchType === "stylus")) event.preventDefault();
    };
    el.addEventListener("touchstart", stop, { passive: false });
    el.addEventListener("touchmove", stop, { passive: false });
    return () => { el.removeEventListener("touchstart", stop); el.removeEventListener("touchmove", stop); };
  }, [draws]);
  return (
    <div ref={root} className={`pdo ${on ? "on" : ""}`} onPointerDown={down} onPointerMove={moved} onPointerUp={up} onPointerCancel={up}
      onClick={(event) => {
        if (tool !== "pin" || event.target !== event.currentTarget) return;
        const [x, y] = at(event);
        open({ id: crypto.randomUUID(), kind: "comment", page, x, y, at: new Date().toISOString() }, event.clientX, event.clientY + 8, true);
      }}>
      {draws && <svg viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true"><path ref={line} /></svg>}
      {notes.map((one) => {
        if (one.kind === "drawing" || (one.kind === "highlight" && !one.text)) return null;
        const [x, y] = one.kind === "comment" ? [one.x, one.y] : [one.rects.at(-1)![0] + one.rects.at(-1)![2], one.rects.at(-1)![1] + 4];
        return <button key={one.id} type="button" style={{ left: Math.min(x * scale, size.w * scale - 22), top: Math.max(22, y * scale) }} title={one.text} aria-label={`Comment: ${one.text ?? ""}`}
          onClick={(event) => { event.stopPropagation(); const box = event.currentTarget.getBoundingClientRect(); open(one, box.left, box.bottom + 6); }}><Icon name="chat" /></button>;
      })}
    </div>
  );
}

/** The words on a highlight or a comment. They are saved while they are written. */
export function NoteWords({ writing, notes, item, change, viewing, close }: {
  writing: Writing; notes: PdfNote[]; item: Item; change: Change; viewing: boolean; close: () => void;
}) {
  const act = useCommands();
  const [swipe] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const there = notes.find((one) => one.id === writing.note.id);
  const note = there ?? writing.note;
  const [text, setText] = useState(note.text ?? "");
  const put = (more: { text?: string; asked?: string; colour?: string }) => change({ put: [{ ...note, ...more } as PdfNote] }, { swipe });
  const write = (next: string) => {
    setText(next);
    if (next.trim() || note.kind !== "comment") put({ text: next.trim() || undefined });
    else if (there) change({ drop: [note.id] }, { swipe });
  };
  const ask = async () => {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    const words = note.kind === "highlight" ? note.quote : note.kind === "comment" ? note.near : undefined;
    const id = crypto.randomUUID();
    const done = await act.branch({ id, questionId: `${id}-1`, question: `${words ? `${quoted(words)}\n` : ""}${sourced(`${item.title}, page ${note.page}`)}\n\n${question}`, items: [item.id] }, besideBox(item.id), true);
    setBusy(false);
    if (!done) return;
    put({ text: question, asked: id });
    close();
  };
  return (
    <QuickBox x={writing.x} top={writing.y} label="Comment" hint="Write a comment" text={text} write={write} near={[note.kind === "highlight" && note.quote, note.by && `By ${note.by}`]}
      readOnly={viewing || busy} focus={!viewing} most={4000} enter={(strong) => void (strong && !viewing && !note.asked ? ask() : close())} leave={close} actions={<>
        {!viewing && !note.asked && <button type="button" disabled={busy || !text.trim()} onClick={() => void ask()} title="Ask an agent about this, in a new conversation (Cmd or Ctrl Enter)"><Icon name="chat" />Ask</button>}
        {note.asked && <button type="button" onClick={() => { close(); act.select(note.asked!); }}><Icon name="chat" />Open the answer</button>}
        <span className="gap" />
        {!viewing && there && <button type="button" className="ib" onClick={() => { change({ drop: [note.id] }); close(); }} aria-label="Remove" title="Remove"><Icon name="trash" /></button>}
        <button type="submit" autoFocus={viewing}>{viewing ? "Close" : "Done"}</button>
      </>}>
      {note.kind === "highlight" && !viewing && <div className="hl" role="group" aria-label="Colour">{HIGHLIGHTS.map(([colour, name]) => <button key={colour} type="button" aria-pressed={note.colour === colour} onClick={() => put({ colour })} aria-label={name} title={name}><i style={{ background: colour }} /></button>)}</div>}
    </QuickBox>
  );
}

const KIND = { highlight: "Highlight", comment: "Comment", drawing: "Drawing" };
/** All notes, page by page. First those whose place is not in the PDF any more. */
export function NoteList({ notes, pages, show, open, change, copy, close }: { notes: PdfNote[]; pages: number; show: (note: PdfNote) => void; open: Layer["open"]; change?: Change; /** Not there while one is made. */ copy?: () => void; close: () => void }) {
  const byAgents = notes.filter((one) => one.by).map((one) => one.id);
  const isLost = (note: PdfNote) => note.page > pages || (note.kind === "highlight" && !!note.lost);
  const groups = Map.groupBy(notes.toSorted((a, b) => Number(isLost(b)) - Number(isLost(a)) || a.page - b.page || topOf(a) - topOf(b)), (one) => (isLost(one) ? "Not found in this version of the PDF" : `Page ${one.page}`));
  return (
    <aside className="pdn" aria-label="Notes">
      <header><button className="lk" disabled={!copy} onClick={copy} title="A new PDF with the notes in it, for other programs. This one stays as it is">Save a copy</button>{change && byAgents.length > 0 && <button className="lk" onClick={() => change({ drop: byAgents })} title="Takes away all that agents marked here. Can be undone">Remove {byAgents.length} by agents</button>}<button className="ib" onClick={close} aria-label="Close the notes" title="Close the notes"><Icon name="close" /></button></header>
      {[...groups].map(([name, all]) => (
        <section key={name}>
          <h3>{name}</h3>
          {all.map((one) => (
            <button key={one.id} type="button" className="one" onClick={(event) => {
              if (!isLost(one)) show(one);
              if (one.kind === "drawing") return;
              const box = event.currentTarget.getBoundingClientRect();
              open(one, box.left - 292, box.top);
            }}>
              <i style={{ background: one.kind === "comment" ? "#1f6fd6" : one.colour }} />
              <span>{one.text && <b>{one.text}</b>}<em>{one.kind === "highlight" ? one.quote : one.text ? "" : KIND[one.kind]}{one.by && ` (${one.by})`}</em></span>
            </button>
          ))}
        </section>
      ))}
    </aside>
  );
}
