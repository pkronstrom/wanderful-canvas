import type { PDFDocumentProxy } from "unpdf/pdfjs";
import { memo, type MouseEvent as ReactMouse, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Comment, Highlight, PdfNote, PdfNotes } from "../pdf-notes.ts";
import type { Item } from "../shared.ts";
import { bytesOf, pdfNotes } from "./api.ts";
import { useCommands, useViewing } from "./commands.ts";
import { Found, Reading, textRef, WholeText } from "./found.tsx";
import { type Paint, PaintBar, PEN } from "./paint-bar.tsx";
import { Icon } from "./parts.tsx";
import type { MarkPassage } from "./passage.tsx";
import { joined, nearest, type PageText as Text, type Piece, placeOf, rectsOf, wordsIn } from "../pdf-words.ts";
import { download } from "./export.ts";
import { drawnAt, openPdf } from "./pdf.ts";
import { baked } from "./pdf-bake.ts";
import { Drawings, type Layer, NoteList, NoteWords, OnFirst, Over, TOOLS, topOf, usePdfNotes, type Writing } from "./pdf-notes.tsx";

// ---- the first page, in the box

type First = { address: string; size: Size };
const firsts = new Map<string, Promise<First>>();
/** One after the other: a canvas can have many. */
let line: Promise<unknown> = Promise.resolve();
async function drawFirst(hash: string): Promise<First> {
  const { doc, close } = await openPdf(await bytesOf(hash));
  try {
    const page = await doc.getPage(1);
    const { width, height } = page.getViewport({ scale: 1 });
    const canvas = document.createElement("canvas");
    const viewport = page.getViewport({ scale: 1000 / Math.max(width, height) });
    [canvas.width, canvas.height] = [Math.ceil(viewport.width), Math.ceil(viewport.height)];
    await page.render({ canvas, viewport }).promise;
    const picture = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (!picture) throw new Error("This PDF could not be shown.");
    return { address: URL.createObjectURL(picture), size: { w: width, h: height } };
  } finally {
    close();
  }
}
function firstOf(hash: string): Promise<First> {
  const known = firsts.get(hash);
  if (known) return known;
  const made = line.then(() => drawFirst(hash));
  line = made.catch(() => firsts.delete(hash));
  firsts.set(hash, made);
  return made;
}
const sizeOf = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1e6).toFixed(1)} MB`);

/** A PDF in its box: its first page with the notes on it. When that cannot be drawn, its text. */
export function PdfCard({ item }: { item: Item }) {
  const act = useCommands();
  const hash = item.file!.hash;
  const root = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [first, setFirst] = useState<{ hash: string; got?: First; problem?: string }>();
  useEffect(() => {
    const watch = new IntersectionObserver((all) => all.some((one) => one.isIntersecting) && setSeen(true));
    watch.observe(root.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    let gone = false;
    firstOf(hash).then((got) => !gone && setFirst({ hash, got }), (error) => !gone && setFirst({ hash, problem: error instanceof Error ? error.message : String(error) }));
    return () => void (gone = true);
  }, [hash, seen]);
  const [layer, setLayer] = useState<PdfNotes>();
  useEffect(() => {
    if (!seen) return;
    if (!item.layer) return setLayer(undefined);
    let gone = false;
    pdfNotes(item.id).then((found) => !gone && setLayer(found), () => {}); // the full view says what is wrong
    return () => void (gone = true);
  }, [item.id, item.layer, seen]);
  const { got, problem } = first?.hash === hash ? first : {};
  // Marked words get their new places when a changed PDF is opened in full. Until then they would be on other words.
  const notes = useMemo(() => layer?.notes.filter((one) => one.page === 1 && !(one.kind === "highlight" && (one.lost || (layer.pdf && layer.pdf !== hash)))), [layer, hash]);
  // Lines start at the words, so they are measured again, as after a scroll.
  useEffect(() => void root.current!.dispatchEvent(new Event("scroll")), [notes, got]);
  return (
    <div className="pdb" ref={root}>
      {got ? <><img src={got.address} alt={`The first page of ${item.title}`} draggable={false} onDoubleClick={() => act.openReader(item.id)} />{!!notes?.length && <OnFirst notes={notes} size={got.size} open={() => act.openReader(item.id)} />}</> : <p className="what">{problem ?? "Loading the PDF…"}</p>}
      {problem ? <Found item={item} /> : <Reading item={item} />}
    </div>
  );
}

// ---- all pages, in full

type Size = { w: number; h: number };
type Hit = { page: number; from: number; to: number };
const textsOf = new WeakMap<PDFDocumentProxy, Map<number, Promise<Text>>>();
function textOf(doc: PDFDocumentProxy, number: number): Promise<Text> {
  const known = textsOf.get(doc) ?? new Map<number, Promise<Text>>();
  textsOf.set(doc, known);
  if (!known.has(number))
    known.set(number, (async () => {
      const { items, styles } = await (await doc.getPage(number)).getTextContent();
      const pieces = items.filter((one) => "str" in one) as Piece[];
      return { pieces, styles, ...joined(pieces) };
    })());
  return known.get(number)!;
}

const pen = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
/** The words of a page over its picture. They cannot be seen, but selected. */
function writeWords(into: HTMLElement, { pieces, styles }: Text, page: readonly number[]): Text_[] {
  const nodes: Text_[] = [];
  const all = document.createDocumentFragment();
  for (const piece of pieces) {
    const style = styles[piece.fontName] as { fontFamily?: string } | undefined;
    const { left, top, size, turn } = placeOf(piece, page, style);
    const span = document.createElement("span");
    const words = document.createTextNode(piece.str);
    nodes.push(words);
    const font = style?.fontFamily ?? "sans-serif";
    pen!.font = `${size}px ${font}`;
    const wide = pen!.measureText(piece.str).width;
    Object.assign(span.style, { left: `${left}px`, top: `${top}px`, fontSize: `${size}px`, fontFamily: font, transform: `${turn ? `rotate(${turn}rad) ` : ""}scaleX(${wide && piece.width ? piece.width / wide : 1})` });
    span.append(words);
    all.append(span);
    if (piece.hasEOL) all.append(document.createElement("br"));
  }
  const end = document.createElement("div");
  end.className = "end";
  all.append(end);
  into.replaceChildren(all);
  return nodes;
}
type Text_ = globalThis.Text;

/** Marked words of a page, as a note for the file. */
async function highlightOf(doc: PDFDocumentProxy, page: number, from: number, to: number): Promise<Pick<Highlight, "page" | "quote" | "from" | "rects"> | undefined> {
  const text = await textOf(doc, page);
  const quote = text.text.slice(from, to);
  const start = from + quote.length - quote.trimStart().length;
  if (!quote.trim()) return undefined;
  const wide = (words: string, style: { fontFamily?: string }) => { pen!.font = `100px ${style.fontFamily ?? "sans-serif"}`; return pen!.measureText(words).width; };
  const { transform } = (await doc.getPage(page)).getViewport({ scale: 1 });
  return { page, quote: quote.trim(), from: start, rects: rectsOf(text, transform, start, start + quote.trim().length, wide) };
}
/** Which words of which pages are selected. */
const placesOf = (range: Range, root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(".pdp")].filter((page) => range.intersectsNode(page)).flatMap((page) => {
    let at = 0;
    let [from, to] = [-1, 0];
    for (const child of page.querySelectorAll(".pdw > span, .pdw > br")) {
      const node = child.firstChild;
      if (!node) { at++; continue; } // the end of a line, or a piece without words
      const long = node.nodeValue!.length;
      if (range.intersectsNode(node)) {
        const [a, b] = [node === range.startContainer ? range.startOffset : 0, node === range.endContainer ? range.endOffset : long];
        if (a < b) { if (from < 0) from = at + a; to = at + b; }
      }
      at += long;
    }
    return from < 0 ? [] : [{ page: Number(page.dataset.page), from, to }];
  });
/** After the PDF itself changed: where the marked words are now. */
async function placedAnew(doc: PDFDocumentProxy, note: Highlight): Promise<Highlight> {
  const { lost: _, ...found } = note;
  const pages = Array.from({ length: doc.numPages }, (_, i) => i + 1).sort((a, b) => Math.abs(a - note.page) - Math.abs(b - note.page));
  for (const page of pages) {
    const place = nearest(wordsIn((await textOf(doc, page)).text, note.quote), page === note.page ? note.from : 0);
    const now = place && (await highlightOf(doc, page, place.from, place.to));
    if (now) return { ...found, ...now };
  }
  return { ...note, lost: true };
}

/** The part of the words of a page from one place to another. */
function rangeOf(nodes: readonly Text_[], starts: readonly number[], { from, to }: Hit): Range | undefined {
  const at = (place: number) => { const i = starts.findLastIndex((start) => start <= place); return i < 0 || !nodes[i] ? undefined : [nodes[i], Math.min(place - starts[i]!, nodes[i].length)] as const; };
  const [first, last] = [at(from), at(to - 1)];
  if (!first || !last) return undefined;
  const range = document.createRange();
  range.setStart(...first);
  range.setEnd(last[0], Math.min(last[1] + 1, last[0].length));
  return range;
}

const PdfPage = memo(function PdfPage({ doc, number, size, scale, root, sized, hits, now, notes, layer }: {
  doc: PDFDocumentProxy; number: number; size: Size; scale: number; root: RefObject<HTMLDivElement | null>; sized: (number: number, size: Size) => void; /** What was looked for, on this page. */ hits?: Hit[]; now?: Hit; notes?: PdfNote[]; layer: Layer;
}) {
  const box = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState(false);
  const [nodes, setNodes] = useState<{ nodes: Text_[]; starts: number[] }>();
  useEffect(() => {
    const watch = new IntersectionObserver((all) => setNear(all.at(-1)!.isIntersecting), { root: root.current, rootMargin: "75% 0px" });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [root]);
  // While the size changes, the picture there is only stretched.
  const [settled, setSettled] = useState(scale);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(scale), 200);
    return () => clearTimeout(timer);
  }, [scale]);
  useEffect(() => {
    if (!near) return;
    let gone = false;
    let task: { cancel: () => void } | undefined;
    void (async () => {
      const page = await doc.getPage(number);
      if (gone) return;
      const { width: w, height: h } = page.getViewport({ scale: 1 });
      sized(number, { w, h });
      const viewport = page.getViewport({ scale: drawnAt(w, h, settled, devicePixelRatio) });
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [Math.floor(viewport.width), Math.floor(viewport.height)];
      const drawing = page.render({ canvas, viewport });
      task = drawing;
      await drawing.promise;
      if (gone) return void (canvas.width = 0);
      setFailed(false);
      picture.current!.replaceChildren(canvas);
    })().catch(() => !gone && setFailed(true));
    return () => { gone = true; task?.cancel(); };
  }, [doc, number, near, settled, sized]);
  useEffect(() => {
    if (!near) return;
    let gone = false;
    void (async () => {
      const [page, text] = await Promise.all([doc.getPage(number), textOf(doc, number)]);
      if (gone) return;
      setNodes({ nodes: writeWords(words.current!, text, page.getViewport({ scale: 1 }).transform), starts: text.starts });
    })().catch(() => {}); // the picture says what is wrong
    return () => {
      gone = true;
      // Far away, a page takes no room. Phones have little for pictures. What is selected stays, so that a selection can go over many pages.
      if (picture.current) { for (const one of picture.current.querySelectorAll("canvas")) one.width = 0; picture.current.replaceChildren(); }
      if (words.current && !getSelection()?.containsNode(words.current, true)) { words.current.replaceChildren(); setNodes(undefined); }
    };
  }, [doc, number, near]);
  useEffect(() => {
    if (!nodes || !hits?.length || !CSS.highlights) return;
    const mine = hits.flatMap((one) => { const range = rangeOf(nodes.nodes, nodes.starts, one); return range ? [[one === now ? "found-now" : "found", range] as const] : []; });
    for (const [name, range] of mine) {
      if (!CSS.highlights.has(name)) CSS.highlights.set(name, new Highlight());
      CSS.highlights.get(name)!.add(range);
    }
    return () => { for (const [name, range] of mine) CSS.highlights.get(name)?.delete(range); };
  }, [nodes, hits, now]);
  useEffect(() => {
    const range = nodes && now && rangeOf(nodes.nodes, nodes.starts, now);
    if (!range || !root.current) return;
    const [at, view] = [range.getBoundingClientRect(), root.current.getBoundingClientRect()];
    if (at.top < view.top + 20 || at.bottom > view.bottom - 20) root.current.scrollTop += at.top - view.top - view.height / 3;
    if (at.left < view.left || at.right > view.right) root.current.scrollLeft += at.left - view.left - view.width / 3;
  }, [nodes, now, root]);
  return (
    <div className="pdp" ref={box} data-page={number} role="group" aria-label={`Page ${number}`} style={{ width: size.w * scale, height: size.h * scale }}>
      <div ref={picture} />
      {failed && <p className="what">This page could not be drawn.</p>}
      {near && <Drawings notes={notes} size={size} />}
      <div className="pdw" ref={words} style={{ width: size.w, height: size.h, transform: `scale(${scale})` }} />
      {near && <Over page={number} notes={notes} size={size} scale={scale} layer={layer} />}
    </div>
  );
});

const WIDEST = 1000;
const between = (value: number) => Math.max(0.5, Math.min(6, value));

/** A PDF in full: its pages below each other, with words that can be selected and looked for. */
export function PdfPages({ item }: { item: Item }) {
  const [asText, setAsText] = useState(false);
  const [open, setOpen] = useState<{ hash: string; doc?: PDFDocumentProxy; first?: Size; problem?: string }>();
  const hash = item.file!.hash;
  useEffect(() => {
    let gone = false;
    let close: (() => void) | undefined;
    void (async () => {
      const got = await openPdf(await bytesOf(hash));
      close = got.close;
      if (gone) return close();
      const { width: w, height: h } = (await got.doc.getPage(1)).getViewport({ scale: 1 });
      if (!gone) setOpen({ hash, doc: got.doc, first: { w, h } });
    })().catch((error) => !gone && setOpen({ hash, problem: error instanceof Error ? error.message : String(error) }));
    return () => { gone = true; close?.(); };
  }, [hash]);
  const { doc, first, problem } = open?.hash === hash ? open : {};
  const hasText = !!textRef(item);
  if (asText || problem)
    return (
      <div className="rs"><div className="col doc">
        {problem ? <p className="what" role="alert">{problem}</p> : <div className="tt"><button className="chip" onClick={() => setAsText(false)}>As pages</button></div>}
        {hasText && <WholeText item={item} />}
      </div></div>
    );
  if (!doc || !first) return <p className="what">Loading the PDF…</p>;
  return <Pages key={hash} item={item} doc={doc} first={first} text={hasText ? () => setAsText(true) : undefined} />;
}

function Pages({ item, doc, first, text }: { item: Item; doc: PDFDocumentProxy; first: Size; text?: () => void }) {
  const act = useCommands();
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [wide, setWide] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [sizes, setSizes] = useState<Record<number, Size>>({});
  const sized = useCallback((number: number, { w, h }: Size) => setSizes((old) => { const was = old[number] ?? first; return was.w === w && was.h === h ? old : { ...old, [number]: { w, h } }; }), [first]);
  const scale = (Math.min(WIDEST, wide - (wide < 600 ? 0 : 32)) / first.w) * zoom;

  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => root.current && setWide(root.current.clientWidth));
    watch.observe(root.current!);
    return () => watch.disconnect();
  }, []);
  // What is in the middle stays there when the size changes.
  const was = useRef(scale);
  useLayoutEffect(() => {
    const el = root.current!;
    const by = was.current > 0 ? scale / was.current : 1;
    was.current = scale;
    if (by === 1) return;
    el.scrollTop = (el.scrollTop + el.clientHeight / 2) * by - el.clientHeight / 2;
    el.scrollLeft = (el.scrollLeft + el.clientWidth / 2) * by - el.clientWidth / 2;
  }, [scale]);
  // Two fingers, on a trackpad or on the glass.
  useEffect(() => {
    const el = root.current!;
    let apart = 0;
    const far = ({ touches: [a, b] }: TouchEvent) => (a && b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0);
    const wheel = (event: WheelEvent) => { if (!event.ctrlKey) return; event.preventDefault(); setZoom((old) => between(old * Math.exp(-event.deltaY / 100))); };
    const start = (event: TouchEvent) => void (apart = event.touches.length === 2 ? far(event) : 0);
    const move = (event: TouchEvent) => {
      if (event.touches.length !== 2 || !apart) return;
      event.preventDefault();
      const [now, before] = [far(event), apart];
      apart = now;
      setZoom((old) => between((old * now) / before));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    return () => { el.removeEventListener("wheel", wheel); el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move); };
  }, []);

  // Between two lines there is nothing to select, and browsers would take the whole page then. So something that fills the page
  // stands right after the last selected word, and the selection rests there.
  useEffect(() => {
    const el = root.current!;
    const down = () => el.classList.add("sel");
    const up = () => {
      el.classList.remove("sel");
      for (const end of el.querySelectorAll<HTMLElement>(".pdw .end")) { end.style.userSelect = ""; end.parentElement!.append(end); }
    };
    const moved = () => {
      const { anchorNode: from, focusNode: to } = getSelection() ?? {};
      const last = to?.parentElement;
      if (!from || !last?.matches(".pdw span") || !el.classList.contains("sel")) return;
      const end = last.parentElement!.querySelector<HTMLElement>(".end")!;
      const back = !!(from.compareDocumentPosition(to!) & Node.DOCUMENT_POSITION_PRECEDING);
      end.style.userSelect = "text";
      if ((back ? last.previousSibling : last.nextSibling) !== end) last.parentElement!.insertBefore(end, back ? last : last.nextSibling);
    };
    el.addEventListener("pointerdown", down);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    document.addEventListener("selectionchange", moved);
    return () => { el.removeEventListener("pointerdown", down); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); document.removeEventListener("selectionchange", moved); };
  }, []);

  const scrolled = () => {
    const el = root.current!;
    const middle = el.scrollTop + el.clientHeight / 2;
    const at = [...el.children].findLastIndex((one) => (one as HTMLElement).offsetTop <= middle);
    setPage(Math.max(1, at + 1));
  };
  const goTo = (number: number) => {
    const to = root.current!.children[Math.max(1, Math.min(doc.numPages, number)) - 1] as HTMLElement | undefined;
    if (to) root.current!.scrollTop = to.offsetTop - 8;
  };

  // ---- the notes on it
  const viewing = useViewing();
  const file = usePdfNotes(item, viewing);
  const { notes, change, step: undo } = file;
  const ready = !!notes && !viewing;
  const [paint, setPaint] = useState<Paint>();
  const [writing, setWriting] = useState<Writing>();
  const [listed, setListed] = useState(false);
  const [copying, setCopying] = useState<{ problem?: string }>();
  const saveCopy = async () => {
    setCopying({});
    try {
      // One of its own, because the notes would show twice in the one that is open.
      const { doc: copy, close } = await openPdf(await bytesOf(item.file!.hash));
      try {
        download(`${item.title.replace(/\.pdf$/i, "")} with notes.pdf`, (await baked(copy, notes!)) as Uint8Array<ArrayBuffer>);
      } finally {
        close();
      }
      setCopying(undefined);
    } catch {
      setCopying({ problem: "The copy could not be made. The notes are still here." });
    }
  };
  const notesOf = useMemo(() => Map.groupBy((notes ?? []).filter((one) => !(one.kind === "highlight" && one.lost)), (one) => one.page), [notes]);
  const near = useCallback(async ({ page, x, y }: Comment) => {
    const text = await textOf(doc, page);
    const { transform } = (await doc.getPage(page)).getViewport({ scale: 1 });
    const far = (piece: Piece) => { const { left, top, size } = placeOf(piece, transform); return Math.hypot(Math.max(left - x, 0, x - left - piece.width), Math.max(top - y, 0, y - top - size)); };
    return text.pieces.filter((one) => one.str.trim()).sort((a, b) => far(a) - far(b))[0]?.str.trim();
  }, [doc]);
  const open = useCallback((note: PdfNote, x: number, y: number, fresh?: boolean) => {
    setWriting({ note, x, y });
    // Agents read the words beside a new comment, because they do not see the place.
    if (fresh && note.kind === "comment") void near(note).then((words) => words && setWriting((old) => (old?.note.id === note.id ? { ...old, note: { ...note, near: words } } : old)), () => {});
  }, [near]);
  const layer = useMemo<Layer>(() => ({ paint: ready ? paint : undefined, change, open }), [ready, paint, change, open]);
  const placing = useRef(false);
  useEffect(() => {
    if (!ready || !file.pdf || file.pdf === item.file!.hash || placing.current) return;
    placing.current = true;
    void (async () => {
      const put: PdfNote[] = [];
      for (const one of notes) if (one.kind === "highlight") put.push(await placedAnew(doc, one));
      change({ put, pdf: item.file!.hash }, { silent: true });
    })().catch(() => {}).finally(() => (placing.current = false));
  }, [ready, file.pdf, notes, doc, item.file, change]);
  useEffect(() => {
    if (!ready) return;
    const mark = async (event: Event) => {
      const { range, colour, text, words, asked } = (event as CustomEvent<MarkPassage>).detail;
      const box = range.getBoundingClientRect();
      const made = await Promise.all(placesOf(range, root.current!).map((one) => highlightOf(doc, one.page, one.from, one.to)));
      const put = made.flatMap((one): Highlight[] => (one ? [{ ...one, id: crypto.randomUUID(), kind: "highlight", colour, at: new Date().toISOString() }] : []));
      if (!put.length) return;
      if (text) put[0]!.text = text;
      if (asked) put[0]!.asked = asked;
      change({ put });
      if (words && !text) open(put[0]!, box.left, box.bottom + 8);
    };
    const marked = (event: Event) => void mark(event).catch(() => {});
    addEventListener("mark-passage", marked);
    return () => removeEventListener("mark-passage", marked);
  }, [ready, doc, change, open]);
  /** A press on marked words opens what is written on them. */
  const pressed = (event: ReactMouse) => {
    const page = (event.target as Element).closest<HTMLElement>(".pdp");
    if (!page || paint || !getSelection()?.isCollapsed) return;
    const box = page.getBoundingClientRect();
    const [x, y] = [(event.clientX - box.left) / scale, (event.clientY - box.top) / scale];
    const note = notesOf.get(Number(page.dataset.page))?.findLast((one) => one.kind === "highlight" && one.rects.some(([l, t, w, h]) => x >= l && x <= l + w && y >= t && y <= t + h));
    if (note) open(note, event.clientX, event.clientY + 12);
  };
  const show = (note: PdfNote) => {
    const to = root.current!.children[note.page - 1] as HTMLElement | undefined;
    if (to) root.current!.scrollTop = to.offsetTop + topOf(note) * scale - root.current!.clientHeight / 3;
  };
  useEffect(() => {
    // What is undone here is on the PDF, not on the canvas behind it.
    const key = (event: KeyboardEvent) => {
      if ((event.target as Element).closest?.("input, textarea")) return;
      if (event.key === "Escape" && paint && !document.querySelector(".pop")) { event.preventDefault(); setPaint(undefined); }
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      event.stopPropagation();
      if (ready) undo(!event.shiftKey);
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [paint, ready, undo]);

  // ---- looking for words
  const [wanted, setWanted] = useState("");
  const [found, setFound] = useState<{ words: string; hits: Hit[]; done: boolean }>({ words: "", hits: [], done: true });
  const [at, setAt] = useState(0);
  useEffect(() => {
    let gone = false;
    const timer = setTimeout(async () => {
      const hits: Hit[] = [];
      setAt(0);
      setFound({ words: wanted, hits: [], done: !wanted.trim() });
      if (!wanted.trim()) return;
      for (let number = 1; number <= doc.numPages && hits.length < 1000; number++) {
        const { text } = await textOf(doc, number).catch(() => ({ text: "" }));
        if (gone) return;
        hits.push(...wordsIn(text, wanted).map((one) => ({ page: number, ...one })));
      }
      setFound({ words: wanted, hits, done: true });
    }, 250);
    return () => { gone = true; clearTimeout(timer); };
  }, [wanted, doc]);
  const now = found.done ? found.hits[at] : undefined;
  useEffect(() => { if (now) goTo(now.page); }, [now]);
  const byPage = useMemo(() => Map.groupBy(found.hits, (one) => one.page), [found.hits]);
  const step = (by: number) => found.hits.length && setAt((old) => (old + by + found.hits.length) % found.hits.length);
  useEffect(() => {
    // The browser would look only on the pages that are drawn just now.
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      event.stopPropagation();
      field.current?.select();
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, []);

  return (
    <>
      <div className="pdh" role="toolbar" aria-label="PDF">
        <label>Page <input key={page} defaultValue={page} inputMode="numeric" size={Math.max(2, `${doc.numPages}`.length)} aria-label={`Page, of ${doc.numPages}`} onFocus={(event) => event.target.select()}
          onKeyDown={(event) => { if (event.key === "Enter" && Number(event.currentTarget.value)) goTo(Math.round(Number(event.currentTarget.value))); }} /> of {doc.numPages}</label>
        <span className="pdz">
          <button className="ib" onClick={() => setZoom((old) => between(old / 1.25))} aria-label="Smaller" title="Smaller">−</button>
          <button className="lk" onClick={() => setZoom(1)} title="Fit the width">{Math.round(zoom * 100)} %</button>
          <button className="ib" onClick={() => setZoom((old) => between(old * 1.25))} aria-label="Larger" title="Larger"><Icon name="plus" /></button>
        </span>
        <span className="pdf-find">
          <input ref={field} type="search" value={wanted} placeholder="Find" aria-label="Find in this PDF" onChange={(event) => setWanted(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); step(event.shiftKey ? -1 : 1); } if (event.key === "Escape" && wanted) { event.stopPropagation(); setWanted(""); } }} />
          {wanted.trim() && <span role="status">{!found.done || found.words !== wanted ? "…" : found.hits.length ? `${at + 1} of ${found.hits.length}` : "Not found"}</span>}
        </span>
        {ready && <button className="chip" aria-label="Draw" aria-pressed={!!paint} onClick={() => setPaint(paint ? undefined : PEN)}><Icon name="sketch" /><span className="word">Draw</span></button>}
        {!!notes?.length && <button className="chip" aria-pressed={listed} onClick={() => setListed(!listed)}>{notes.length} {notes.length === 1 ? "note" : "notes"}</button>}
        {text && <button className="chip" onClick={text}>As text</button>}
        <button className="ib" onClick={() => act.saveFile(item)} aria-label="Save a copy" title={`Save a copy, ${sizeOf(item.file!.size)}`}><Icon name="save" /></button>
      </div>
      {(file.problem ?? copying?.problem) && <p className="what pdq" role="alert">{file.problem ?? copying?.problem}</p>}
      {ready && paint && <PaintBar className="pdt" tools={TOOLS} paint={paint} set={setPaint} fingers undo={file.canUndo ? () => undo(true) : undefined} redo={file.canRedo ? () => undo(false) : undefined} done={() => setPaint(undefined)} />}
      <div className="pdx">
      <div className="pds" ref={root} tabIndex={0} aria-label="Pages" onClick={pressed} data-passage={item.id} onScroll={scrolled}>
        {wide > 0 && Array.from({ length: doc.numPages }, (_, i) => <PdfPage key={i} doc={doc} number={i + 1} size={sizes[i + 1] ?? first} scale={scale} root={root} sized={sized} hits={byPage.get(i + 1)} now={now?.page === i + 1 ? now : undefined} notes={notesOf.get(i + 1)} layer={layer} />)}
      </div>
      {listed && !!notes?.length && <NoteList notes={notes} pages={doc.numPages} show={show} open={open} change={ready ? change : undefined} copy={copying && !copying.problem ? undefined : () => void saveCopy()} close={() => setListed(false)} />}
      </div>
      {writing && <NoteWords key={writing.note.id} writing={writing} notes={notes ?? []} item={item} change={change} viewing={viewing} close={() => setWriting(undefined)} />}
    </>
  );
}
