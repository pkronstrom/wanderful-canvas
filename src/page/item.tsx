import { isSketch, Sketch } from "./sketch.tsx";
import { isPage, pageWidth, WebPage } from "./web.tsx";
import { tick } from "./tick.ts";
import { useFirstModel } from "./picker.tsx";
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Exchange, type FileRef, isPdf, type Item, type NodeLayout, type SeenItem, type Told, type UsedItem, wordsRef } from "../shared.ts";
import { type Amount, amountOf, MAX_SENT, partOf, readOf, SHORT } from "../amount.ts";
import { follow, merge } from "../merge.ts";
import { type Due, lasts } from "../path.ts";
import { targetOf } from "../ref-link.ts";
import { type RefInfo, RefsContext, type Use, useLinked, useRefInfo, useUses } from "./refs.ts";
import { leadsTo } from "../note-links.ts";
import { useNames } from "./names.tsx";
import { PULLED, pulledFrom } from "./pulled.ts";
import { hostOf, plainChoice, PluginCard, PluginsContext, usePlugin } from "./plugin.tsx";
import { isTable } from "./table.tsx";
import { useFile } from "./item-file.ts";
import { Address, LinkCard, PreviewButton, PreviewLook } from "./link-card.tsx";
import { isBareLink, isOnlyAddress, startsOpen } from "./links.ts";
import { useCommands, useViewing } from "./commands.ts";
import { around, ITEM_WIDTH, zIndexOf } from "./layout.ts";
import type { Shape } from "./small.ts";
import { LockMark, MoreButton, RemoveButton } from "./menu.tsx";
import { useSlash } from "./skills.tsx";
import { TallHandle, whole } from "./tall.tsx";
import { AskButton, freshen, useAsking, useDraft } from "./exchange.tsx";
import { Sound } from "./sound.tsx";
import { bring, heightInField, heightOf, letterAt, sameSpot } from "./spot.ts";
import { canOpen, Found, LinkState, Offered, Reading, textRef, WholeText } from "./found.tsx";
import { PdfCard, PdfPages } from "./pdf.tsx";
import { videoOf } from "../video.ts";
import { TOUCH } from "./look.ts";
import { BackButton, Icon, Markdown } from "./parts.tsx";

/** Everything on the map that is not a conversation, by id. */
export const ItemsContext = createContext<ReadonlyMap<string, Item>>(new Map());
export const useItems = () => useContext(ItemsContext);
/** What goes with the next question of each conversation. */
/** The note that is open over the whole page. Only that editor is there then, so two never work on the same draft. */
export const ReaderContext = createContext<string | undefined>(undefined);
export const DueContext = createContext<ReadonlyMap<string, Due[]>>(new Map());
const NOTHING_DUE: Due[] = [];
export const useDue = (conversation: string) => useContext(DueContext).get(conversation) ?? NOTHING_DUE;

const ICON = { note: "md", link: "link", image: "image", file: "clip", ref: "ref" } as const;
const sizeOf = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1e6).toFixed(1)} MB`);

/** By the end of its name when that says more than the type does, which is long or unknown for most. */
const kindOf = (mime: string, name: string) => (/csv|tab-separated/.test(mime) ? "Table" : mime.startsWith("text/") ? "Text" : (/[^.]\.([a-z0-9]{1,10})$/i.exec(name)?.[1]!.toUpperCase() ?? mime));

function Picture({ item }: { item: Item }) {
  const act = useCommands();
  const { address, failed } = useFile(item.small ?? item.file);
  if (failed) return <p className="what">This picture could not be loaded.</p>;
  return address ? <img {...whole()} src={address} alt={item.title} draggable={false} onDoubleClick={() => act.openReader(item.id)} /> : <p className="what">Loading the picture…</p>;
}

/** A picture over the whole page: all of it, or in its own size with the pointed place under the pointer. */
function WholePicture({ item }: { item: Item }) {
  const act = useCommands();
  const { address, failed } = useFile(item.file);
  const pane = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [own, setOwn] = useState(false);
  /** Whether its own size is larger than what fits. */
  const [more, setMore] = useState(false);
  const spot = useRef<{ x: number; y: number; left: number; top: number }>(undefined);
  const measure = () => {
    const [box, img] = [pane.current, image.current];
    if (box && img) setMore(img.naturalWidth > box.clientWidth || img.naturalHeight > box.clientHeight);
  };
  useLayoutEffect(() => {
    const watch = new ResizeObserver(measure);
    watch.observe(pane.current!);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const [box, img, at] = [pane.current!, image.current, spot.current];
    spot.current = undefined;
    if (!own || !img || !at) return;
    box.scrollLeft = at.x * img.offsetWidth - at.left;
    box.scrollTop = at.y * img.offsetHeight - at.top;
  }, [own]);
  const turn = (event?: { clientX: number; clientY: number }) => {
    const [box, img] = [pane.current!.getBoundingClientRect(), image.current!.getBoundingClientRect()];
    const [x, y] = event ? [event.clientX, event.clientY] : [box.left + box.width / 2, box.top + box.height / 2];
    spot.current = { x: (x - img.left) / img.width, y: (y - img.top) / img.height, left: x - box.left, top: y - box.top };
    setOwn(!own);
  };
  return (
    <>
      <div className="tt pich">
        {(more || own) && <button className="chip" aria-pressed={own} onClick={() => turn()}>Actual size</button>}
        <button className="chip" onClick={() => act.saveFile(item)}><Icon name="save" />Save a copy</button>
      </div>
      <div ref={pane} className={`pic ${own ? "own" : more ? "more-in" : ""}`} tabIndex={0} aria-label="Picture">
        {address ? <img ref={image} src={address} alt={item.title} draggable={false} onLoad={measure} onClick={(event) => (more || own) && turn(event)} /> : <p className="what" role={failed ? "alert" : undefined}>{failed ? "This picture could not be loaded." : "Loading the picture…"}</p>}
      </div>
    </>
  );
}

function FileBody({ item }: { item: Item }) {
  const act = useCommands();
  if (isPdf(item)) return <PdfCard item={item} />;
  return (
    <><p className="what">
      {kindOf(item.file!.mime, item.title)} · {sizeOf(item.file!.size)} <button className="lk" onClick={() => act.saveFile(item)}>Save a copy</button>
    </p>
    <Sound item={item} />
    {textRef(item) && <Found item={item} />}</>
  );
}

function LinkBody({ item }: { item: Item }) {
  const [playing, setPlaying] = useState(false);
  const video = videoOf(item.text);
  const { address } = useFile(item.small);
  if (item.card) return <><LinkCard item={item} /><LinkState item={item} /></>;
  return (
    <>
      {video && (playing
        ? <iframe src={`/video#${video.id},${Math.floor(Number(video.start) || 0)}`} title="Video" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" />
        : address
          ? <button className="play poster" onClick={() => setPlaying(true)} aria-label="Play from YouTube" title="Play from YouTube"><img src={address} alt="" draggable={false} /><span><Icon name="play" /></span></button>
          : <button className="play" onClick={() => setPlaying(true)}><Icon name="play" />Play from YouTube</button>)}
      {!isOnlyAddress(item) && <p className="what"><Address address={item.text} /></p>}
      <Sound item={item} />
      <Found item={item} />
    </>
  );
}

const WHAT = { conversation: "Conversation", answer: "Answer", canvas: "Canvas", note: "Note", link: "Link", image: "Picture", file: "File", ref: "Reference" } as const;
/** What a reference points to, and where that is. */
/** A canvas as it is now, without the words. */
function SmallCanvas({ shapes, open }: { shapes: Shape[]; open(): void }) {
  if (!shapes.length) return <p className="what small" onDoubleClick={open}>Nothing on it yet.</p>;
  const { x, y, w, h } = around(shapes);
  return (
    <svg className="small" viewBox={`${x} ${y} ${w} ${h}`} style={{ aspectRatio: `${w}/${h}` }} role="img" aria-label="A small picture of this canvas" onDoubleClick={open}>
      {shapes.map(({ id, what, tint, ...rect }) => <rect key={id} className={`is-${what}`} data-tint={tint} x={rect.x} y={rect.y} width={rect.w} height={rect.h} rx={8} />)}
    </svg>
  );
}

function RefBody({ item }: { item: Item }) {
  const act = useCommands();
  const info = useRefInfo(item.id);
  const viewing = useViewing();
  const to = targetOf(item.text);
  if (!to || !info) return <p className="what">This version of Wanderful cannot show what this points to.</p>;
  if (info.gone) return <p className="what">The original was removed.</p>;
  return (
    <>
      <p className="what">{WHAT[info.what]}{info.canvas && <>, on “{info.canvas}”</>} <button className="lk" onClick={() => act.goTo(to)}>Go there</button>
        {info.from && !viewing && <> <button className="lk" title="A conversation on this canvas that knows all that was said there" onClick={() => document.dispatchEvent(new CustomEvent("wanderful:go-on", { detail: item.id }))}>Continue here</button></>}</p>
      {info.shapes && <SmallCanvas shapes={info.shapes} open={() => act.goTo(to)} />}
      {info.private && <p className="what">Hidden from other agents, so they only hear that something private is here.</p>}
      {info.summary && <div className="nv still"><Markdown text={info.summary} /></div>}
    </>
  );
}

/** Which names the links in a note lead to, and what a press on one does. */
function useLinks(item: Item) {
  const act = useCommands();
  const linked = useLinked();
  const { boxes, tabs } = linked;
  const known = useCallback((name: string) => !!leadsTo(name, item.tab, boxes, tabs), [boxes, tabs, item.tab]);
  /** Whether there was one. */
  const follow = (event: { target: EventTarget; preventDefault(): void }) => {
    const name = (event.target as Element).closest<HTMLElement>("[data-wiki]")?.dataset.wiki;
    if (name === undefined) return false;
    event.preventDefault();
    act.followLink(name, item);
    return true;
  };
  const keys = (event: React.KeyboardEvent) => event.key === "Enter" && follow(event);
  /** The browser drags the link, and this says which note it is from. */
  const drag = (event: React.DragEvent) => {
    const pulled = event.target instanceof Element && pulledFrom(event.target, item, linked);
    if (!pulled) return;
    event.dataTransfer.effectAllowed = "all";
    event.dataTransfer.setData(PULLED, JSON.stringify(pulled));
    if (pulled.box) event.dataTransfer.setData("text/plain", `[[${(event.target as Element).closest<HTMLElement>("[data-wiki]")!.dataset.wiki}]]`);
  };
  return { known, follow, keys, drag };
}

/** A note shows its Markdown until it is clicked. It is edited in place, and stored when the user pauses or leaves it. Until then the words are kept in this browser. */
function NoteBody({ item, focus, active, large = false }: { item: Item; focus: boolean; /** The box is chosen. The first click only does that. */ active: boolean; large?: boolean }) {
  const act = useCommands();
  const [draft, setDraft] = useDraft(`note:${item.id}`);
  const [draftOf, setDraftOf] = useDraft(`note-of:${item.id}`);
  /** The text that the draft was written on. */
  const [draftBase, setDraftBase] = useDraft(`note-base:${item.id}`);
  /** What was on its way to be saved, to recognise it when the page closed before the answer. */
  const [sent, setSent] = useDraft(`note-sent:${item.id}`);
  const [text, setText] = useState(draft || item.text);
  const [failed, setFailed] = useState(false);
  const [theirs, setTheirs] = useState<{ text: string; stamp: string }>();
  const viewing = useViewing();
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const links = useLinks(item);
  useLayoutEffect(() => {
    if (viewing) setEditing(false);
  }, [viewing]);
  useLayoutEffect(() => {
    if (focus) setEditing(true);
  }, [focus]);
  const page = useRef<HTMLDivElement>(null);
  /** The checkbox that was pressed with a key. The words are drawn anew, and the keys stay with it. */
  const kept = useRef<number>(undefined);
  useLayoutEffect(() => {
    const boxes = page.current?.querySelectorAll<HTMLElement>("[data-check]") ?? [];
    for (const box of boxes) {
      box.tabIndex = 0;
      box.role = "checkbox";
      box.ariaChecked = String(box.dataset.check === "yes");
      box.ariaLabel = (box.closest("li")?.textContent ?? "").trim().split("\n")[0]!;
    }
    if (kept.current !== undefined) boxes[kept.current]?.focus({ preventScroll: true });
    kept.current = undefined;
  }, [text, editing, viewing]);
  /** Whether the box was chosen when the press began: the click itself chooses it before it comes here. */
  const pressed = useRef(false);
  /** The place in the words where the user is, and how high it is on the screen. It stays there when the note changes between shown and written. */
  const spot = useRef<{ at: number; y: number }>(undefined);
  useLayoutEffect(() => {
    const [here, el] = [spot.current, field.current];
    spot.current = undefined;
    if (editing) {
      el?.focus({ preventScroll: true });
      if (!here || !el) return;
      el.setSelectionRange(here.at, here.at);
      return bring(el, heightInField(el, here.at), here.y);
    }
    const now = here && page.current && sameSpot(latest.current, here.at, page.current.textContent!);
    const y = now == null ? undefined : heightOf(page.current!, now);
    if (y !== undefined) bring(page.current!, y, here!.y);
  }, [editing]);
  const shut = () => {
    const el = field.current;
    if (el) spot.current = { at: el.selectionStart, y: heightInField(el, el.selectionStart) };
    setEditing(false);
    void save();
  };
  /** What is stored as far as this editor knows, and which content of the file that is. */
  const older = !!draft && !!draftOf && sent !== item.text && draftOf !== (item.stamp ?? "none");
  const stored = useRef(older && draftBase ? draftBase : item.text);
  const based = useRef(older ? (draftOf === "none" ? undefined : draftOf) : item.stamp);
  const keepDraft = (words: string) => {
    setDraft(words);
    setDraftOf(words && (based.current ?? "none"));
    setDraftBase(words && stored.current);
  };
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(text);
  const saving = useRef(false);
  /** Whether `stored` is what this draft was written on. */
  const sure = useRef(!older || !!draftBase);
  const caret = useRef<[number, number]>(undefined);
  /** What came in while saving, to look at once it is known which of these was the own change. */
  const missed = useRef<{ text: string; stamp?: string }[]>([]);
  const change = (next: string) => {
    latest.current = next;
    setText(next);
  };
  useLayoutEffect(() => {
    if (caret.current) field.current?.setSelectionRange(...caret.current);
    caret.current = undefined;
  }, [text]);
  /** Puts what somebody else wrote and what was typed here together. Not possible when both changed the same lines: then the user chooses. */
  const weave = (words: { text: string; stamp?: string }): boolean => {
    const mine = latest.current;
    // The draft is shared with other windows on this note, so only the one that is written in touches it.
    const wrote = mine !== stored.current;
    const both = mine === words.text ? mine : sure.current ? merge(stored.current, mine, words.text) : undefined;
    if (both === undefined) return false;
    const box = field.current;
    if (box && both !== mine) caret.current = [follow(mine, both, box.selectionStart), follow(mine, both, box.selectionEnd)];
    stored.current = words.text;
    based.current = words.stamp;
    sure.current = true;
    if (both !== mine) change(both);
    if (both === words.text) {
      if (wrote) keepDraft("");
    } else {
      keepDraft(both);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void last.current(), 800);
    }
    return true;
  };
  useEffect(() => {
    if (saving.current) missed.current.push({ text: item.text, stamp: item.stamp });
    else if (item.stamp !== based.current || item.text !== stored.current) weave(item);
  }, [item.text, item.stamp]);
  const save = async (): Promise<void> => {
    clearTimeout(timer.current);
    const words = latest.current;
    if (words === stored.current || saving.current) return;
    saving.current = true;
    setSent(words);
    const done = await act.editItem(item.id, words, based.current);
    saving.current = false;
    setSent("");
    const came = missed.current;
    missed.current = [];
    setFailed(!done);
    if (done?.theirs && weave(done.theirs)) return setTheirs(undefined);
    setTheirs(done?.theirs);
    if (!done || done.theirs) return;
    stored.current = words;
    based.current = done.stamp;
    sure.current = true;
    // Only what came after the own change is news.
    const own = came.findLastIndex((one) => one.stamp === done.stamp);
    const newer = own >= 0 ? came.at(-1) : undefined;
    if (newer && newer.stamp !== done.stamp && weave(newer)) return;
    if (latest.current === words) {
      keepDraft("");
    } else {
      keepDraft(latest.current);
      timer.current = setTimeout(() => void last.current(), 400);
    }
  };
  /** One side wins where both changed the same lines. Everything else that either changed is kept. */
  const choose = (words: { text: string; stamp: string }, prefer: "one" | "other") => {
    const text = sure.current ? merge(stored.current, latest.current, words.text, prefer) : prefer === "one" ? latest.current : words.text;
    stored.current = words.text;
    based.current = words.stamp;
    sure.current = true;
    change(text);
    keepDraft(text === words.text ? "" : text);
    setTheirs(undefined);
    void save();
  };
  const write = (words: string) => { change(words); keepDraft(words); clearTimeout(timer.current); if (!theirs) timer.current = setTimeout(() => void last.current(), 800); };
  const names = useNames(text, write, field, item);
  /** Whether it could be changed. */
  const check = (box: Element): boolean => {
    const all = [...page.current!.querySelectorAll("[data-check]")];
    const at = all.indexOf(box);
    const next = !theirs && tick(latest.current, at, all.length);
    if (!next) return false;
    if (box === document.activeElement) kept.current = at;
    change(next);
    keepDraft(next);
    void save();
    return true;
  };
  const last = useRef(save);
  last.current = save;
  useEffect(() => {
    void last.current(); // what was typed just before the page was closed
    return () => void last.current();
  }, []);
  return (
    <>
      {theirs && <p className="what" role="alert">The same lines were changed somewhere else while you were writing. <button className="lk" onClick={() => choose(theirs, "one")}>Keep mine</button> <button className="lk" onClick={() => choose(theirs, "other")}>Use the other</button></p>}
      {viewing ? <div key="view" className="nv" {...whole()} onClick={links.follow} onKeyDown={links.keys}>{text.trim() ? <Markdown text={text} breaks known={links.known} /> : <p className="empty">An empty note.</p>}</div> : !editing && text.trim() ? (
        <div ref={page} className="nv" {...whole()} data-passage={item.id} onDragStart={links.drag} tabIndex={0} aria-label="Note. Press Enter to edit" title={active ? "Click to edit" : undefined} onPointerDown={() => { pressed.current = active; }}
          onClick={(event) => {
            if (links.follow(event)) return;
            const box = (event.target as Element).closest("[data-check]");
            if (box && check(box)) return;
            if (pressed.current && !(event.target as Element).closest("a, button") && getSelection()?.isCollapsed !== false) {
              const letter = letterAt(event.currentTarget, event.clientX, event.clientY);
              const at = letter === undefined ? undefined : sameSpot(event.currentTarget.textContent!, letter, latest.current);
              if (at !== undefined) spot.current = { at, y: heightOf(event.currentTarget, letter!) ?? event.clientY };
              setEditing(true);
            } }}
          onKeyDown={(event) => {
            if (links.keys(event)) return;
            const box = (event.target as Element).closest("[data-check]");
            if (box && event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) check(box);
            }
            if (event.key === "Enter" && event.target === event.currentTarget) { event.preventDefault(); setEditing(true); }
          }}><Markdown text={text} breaks known={links.known} /></div>
      ) : <textarea ref={field} className="nb" data-passage={item.id} name="note" placeholder="Write a note" aria-label="Note" value={text} spellCheck={false} rows={Math.min(large ? 1000 : 12, Math.max(large ? 12 : 2, text.split("\n").length + Math.floor(text.length / (large ? 85 : 45))))} onFocus={() => setEditing(true)} {...names.field} onBlur={() => { names.field.onBlur(); shut(); }}
        onKeyDown={(event) => { if (names.keys(event)) return; if (event.key === "Escape") { if (!large) event.stopPropagation(); event.currentTarget.blur(); } }}
        onChange={(event) => write(event.target.value)} />}
      {names.list}
      {failed && <p className="what" role="alert">Not saved, so agents get the earlier words. <button className="lk" onClick={() => void save()}>Save</button></p>}
    </>
  );
}

/** What a box says when its file cannot be shown. A note keeps its last words below. */
function Trouble({ item }: { item: Item }) {
  const act = useCommands();
  const viewing = useViewing();
  return (
    <>
      {item.problem === "missing"
        ? <p className="what" role="alert">The file is gone. {!viewing && <><button className="lk" onClick={() => act.recoverItem(item.id)}>Bring it back</button> <button className="lk" onClick={() => act.removeItem(item.id)}>Remove the box</button></>}</p>
        : <p className="what" role="alert">Another program changed this file, and it cannot be shown here any more.{item.text && " These are the last words that were read."}</p>}
      {item.kind === "note" && item.text && <div className="nv" {...whole()}><Markdown text={item.text} breaks /></div>}
    </>
  );
}

/** Not the user's own words, or not any more. */
export const Outside = ({ how }: { how: NonNullable<Item["outside"]> }) => { const say = how === "folder" ? "From a file that appeared in the folder" : `${how === "added" ? "Added" : "Changed"} by an agent in another program`; return <span className="pv outside" role="img" title={say} aria-label={say}><Icon name="agent" /></span>; };

export const Private = () => <span className="pv" title="Agents do not see this when they look over the canvas" aria-label="Private"><Icon name="hidden" /></span>;

/** Shows that something is pinned, and takes the pin off. */
export function Pin({ id }: { id: string }) {
  const act = useCommands();
  if (useViewing()) return <span className="ib pn1" role="img" title="Every conversation is told that this is here" aria-label="Pinned"><Icon name="pin" /></span>;
  return <button className="ib pn1" title="Every conversation is told that this is here. Click to unpin" aria-label="Unpin" onClick={() => act.setPinned(id, false)}><Icon name="pin" /></button>;
}

/** Sketches and pages are known by their name alone. */
const nameOf = (item: Item) => (isSketch(item) || isPage(item) ? item.title.replace(/\.(svg|html?)$/i, "") : item.title);

/** A note over the whole page. */
export function NoteReader({ item, exchanges, conversations, close }: { item: Item; exchanges: readonly Exchange[]; conversations: { id: string; name: string }[]; close: () => void }) {
  const act = useCommands();
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!root.current?.contains(document.activeElement)) root.current?.focus();
  }, []);
  const plugin = usePlugin(item);
  const plain = plainChoice(item, useContext(PluginsContext));
  const connected = conversations.filter((one) => item.attached.includes(one.id));
  return (
    <section className="reader" ref={root} tabIndex={-1} aria-label={item.title}>
      <header className="rh">
        <nav aria-label="Note"><span><button aria-current>{nameOf(item)}</button></span></nav>{item.pinned && <Pin id={item.id} />}{item.private && <Private />}
        {plain && <button className="chip" onClick={plain.run}>{plain.label}</button>}
        <BackButton close={close} />
      </header>
      <div className="rs"><div className={`col ${plugin || isSketch(item) || isPage(item) || isPdf(item) || item.kind === "image" ? "paper" : isTable(item) ? "doc wide" : "doc"}`}>{item.problem ? <Trouble item={item} /> : plugin ? <PluginCard key={`${item.id} ${plugin.id}`} item={item} plugin={plugin} large exchanges={exchanges} /> : isSketch(item) ? <Sketch item={item} active large /> : isPage(item) ? <WebPage item={item} large /> : isPdf(item) ? <PdfPages item={item} /> : item.kind === "image" ? <WholePicture key={item.file?.hash} item={item} /> : item.kind !== "note" ? <>{item.card && <LinkCard item={item} large />}<WholeText item={item} /></> : <NoteBody active item={item} focus={!item.text && !TOUCH} large />}</div></div>
      {item.kind === "note" && connected.length > 0 && <div className="note calm"><span>Changes go with the next question in {connected.map((one, index) => <span key={one.id}>{index > 0 && ", "}<button className="lk" onClick={() => act.openReader(one.id)}>{one.name || "New conversation"}</button></span>)}</span></div>}
    </section>
  );
}

/** A note, picture, link or file on the map, with a field to ask about it. */
export const ItemNode = memo(function ItemNode({ item, layout, x, y, z, hidden, active, lit, focus }: {
  item: Item; layout?: NodeLayout; x: number; y: number; /** Its layer, also while it is dragged. */ z?: number; hidden: boolean; active: boolean; lit: boolean; focus: boolean;
}) {
  const act = useCommands();
  const viewing = useViewing();
  const { id } = item;
  const title = nameOf(item);
  const plugin = usePlugin(item);
  const opens = canOpen(item, useContext(PluginsContext));
  const info = useRefInfo(id);
  const uses = useUses(id);
  const points = item.kind === "ref" && info && !info.gone ? targetOf(item.text) : undefined;
  const open = layout?.open ?? startsOpen(item);
  /** Always one row, whatever was chosen. It only opens for a question. */
  const slim = isBareLink(item);
  const [look, setLook] = useState<string[]>();
  const reading = useContext(ReaderContext) === id;
  const unsent = [...useContext(DueContext).values()].some((due) => due.some((one) => one.id === id && one.changed));
  const [text, setText] = useDraft(`item:${id}`);
  const [sending, setSending] = useState(false);
  /** The same words keep the same ids until they are taken. */
  const pending = useRef<{ text: string; id: string }>(undefined);
  const { picked, pick, row: modelRow } = useFirstModel();
  const field = useRef<HTMLTextAreaElement>(null);
  const slash = useSlash(text, setText, field);
  const { asked, toggle } = useAsking(active);
  // What was just added takes a question right away, except on a phone, where that would open the keyboard.
  const asking = !viewing && (asked || !!text || (focus && !TOUCH));
  useLayoutEffect(() => {
    if (!asked || !(open || slim) || !field.current || getSelection()?.isCollapsed === false) return;
    // A click in a note, a drawing or a page is for that.
    const now = document.activeElement;
    if (now !== field.current && now?.closest("[data-node]")?.getAttribute("data-node") === id && now.matches("input, textarea, iframe, svg")) return;
    field.current.focus({ preventScroll: true });
    // Until the user types or clicks here, a paste makes another box, and Delete takes this one away.
    if (!TOUCH && !text) freshen(field.current, "box");
  }, [asked, open]);
  useLayoutEffect(() => {
    if (!focus || hidden || !field.current || TOUCH || (item.kind === "note" && !item.text)) return;
    field.current.focus({ preventScroll: true });
    // Until the user types or clicks here, another paste makes another box, and undo takes this one back.
    freshen(field.current, "box");
  }, [focus, hidden]);
  const send = async () => {
    if (!text.trim() || sending) return;
    if (pending.current?.text !== text) pending.current = { text, id: crypto.randomUUID() };
    setSending(true);
    if (await act.branch({ id: pending.current.id, question: text, questionId: `${pending.current.id}-1`, items: [id], model: picked }, { x: x + ((open ? layout?.w : layout?.lowW) ?? ITEM_WIDTH) + 110, y })) {
      pending.current = undefined;
      setText("");
      pick(undefined);
    }
    setSending(false);
  };
  /** Words take no more room than they need. What is drawn fills the height that it was given. */
  const words = (item.kind === "note" && !plugin && !isPage(item) && !isSketch(item)) || (item.kind === "link" && (!!item.card || !videoOf(item.text)));
  return (
    <section className={`node item is-${isSketch(item) ? "sketch" : isPage(item) ? "page" : item.kind} ${open && !slim ? "" : "low"} ${active ? "on" : ""} ${lit ? "lit" : ""} ${layout?.locked ? "locked" : ""}`} data-node={id} data-tint={item.colour} data-words={words ? "" : undefined} tabIndex={-1} aria-label={title} aria-current={active || undefined}
      style={{ left: x, top: y, zIndex: zIndexOf(z), width: (open ? layout?.w : layout?.lowW) ?? (open && isPage(item) ? pageWidth(item) : ITEM_WIDTH), [words && !layout?.roomy ? "maxHeight" : "height"]: open && !slim ? layout?.h : undefined, visibility: hidden ? "hidden" : undefined }}>
      <header className="hd" data-drag={id} onDoubleClick={() => (points && "canvas" in points ? act.goTo(points) : opens && act.openReader(id))}>
        <Icon name={videoOf(item.text) && item.kind === "link" ? "play" : isSketch(item) ? "sketch" : isPage(item) ? "page" : ICON[item.kind]} />
        {isOnlyAddress(item) ? <span className="nt"><a data-node-title={id} href={item.text} target="_blank" rel="noopener noreferrer" title={item.text} draggable={false}>{title}</a></span> : <button className="nt" data-node-title={id} title={points ? `Go to “${title}”` : (item.path ?? title)} onClick={() => (points ? act.goTo(points) : act.select(id))}>{!open && (item.card || item.file?.plain) ? <><span>{title}</span><small>{hostOf(item.text)}</small></> : title}</button>}
        {item.outside && <Outside how={item.outside} />}
        {unsent && <span className="un" role="img" title="Changed. The agent hears of it with your next question" aria-label="Changed, not sent yet" />}
        <span className="hb">
          {!open && item.pinned && <Pin id={id} />}
          {layout?.locked ? <LockMark title={title} layout={layout} /> : <RemoveButton title={title} remove={() => act.removeItem(id)} />}
          <MoreButton title={title} />
          {(open || slim) && <AskButton title={title} on={asking} toggle={() => { toggle(); if (!active) act.select(id); }} />}
          {!layout?.locked && !slim && <button className={`ib fold ${open ? "op" : ""}`} onClick={() => act.arrange([{ ...layout, id, open: !open }])} aria-expanded={open} aria-label={open ? "Collapse" : "Expand"} title={open ? "Collapse" : "Expand"}><Icon name="chev" /></button>}
          {(open || viewing) && opens && <button className="ib" onClick={() => act.openReader(id)} aria-label={`Open ${title} full screen`} title="Open full screen"><Icon name="full" /></button>}
        </span>
        {/* What it is stays in the corner, and what can be done comes beside it. */}
        {open && item.pinned && <Pin id={id} />}
        {item.private && <Private />}
        {slim && <PreviewButton item={item} look={setLook} />}
      </header>
      {(open || slim) && (
        <>
          {slim && look && !viewing && <PreviewLook ids={look} close={() => setLook(undefined)} />}
          {slim && active && item.reading?.problem && <p className="what" role="alert">{item.reading.problem}</p>}
          {item.suggested && !viewing && <p className="what sug">Every conversation should know this? <button className="lk" onClick={() => act.setPinned(id, true)}>Pin</button> <button className="lk" onClick={() => act.setPinned(id, false)}>No</button></p>}
          <Offered id={id} />
          {!slim && <div className="ibody" {...(plugin || isSketch(item) || isPage(item) || item.kind === "image" ? {} : whole())}>
            <UsedOn id={id} uses={uses} />
            {plugin && item.kind === "file" && item.reading?.problem && <Reading item={item} />}
            {item.problem ? <Trouble item={item} /> : item.kind === "note" && !plugin ? (reading ? <div className="nv" {...whole()} data-passage={item.id}><Markdown text={item.text} breaks /></div> : <NoteBody item={item} active={active} focus={focus && !hidden && !item.text} />) : isSketch(item) && !reading ? <Sketch item={item} active={active} /> : item.kind === "image" ? <Picture item={item} /> : item.kind === "link" ? <LinkBody item={item} /> : item.kind === "ref" ? <RefBody item={item} /> : isPage(item) ? <WebPage item={item} /> : plugin ? <PluginCard key={plugin.id} item={item} plugin={plugin} active={active} covered={reading} /> : <FileBody item={item} />}
          </div>}
          {open && !slim && <TallHandle id={id} title={title} layout={layout} />}
          {asking && <div className={`qa ${text || picked ? "has" : ""}`}><form className="cp" onSubmit={(event) => { event.preventDefault(); void send(); }}>
            <textarea ref={field} rows={1} name="question" value={text} aria-label={`Ask about ${title}`} placeholder="Ask about this" onChange={(event) => { delete event.target.dataset.fresh; setText(event.target.value); }}
              {...slash.field} onPointerDown={(event) => delete event.currentTarget.dataset.fresh} onBlur={(event) => { delete event.target.dataset.fresh; slash.field.onBlur(); }}
              onKeyDown={(event) => { if (slash.keys(event)) return; if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
            {slash.list}
            <button className="go" aria-label="Send" title="Send" disabled={!text.trim() || sending}><Icon name="send" /></button>
          </form>{modelRow}</div>}
        </>
      )}
      <div className={`rz ${open && !slim ? "" : "side"}`} data-size={id} />
    </section>
  );
});

/** How long the text is that an agent gets. In boxes from before that was stored, the bytes come close. */
function charsOf(item: Item): number {
  const file = wordsRef(item);
  return item.kind === "note" ? item.text.length : (file?.chars ?? file?.size ?? 0);
}
/** Letters are not what models count, but four of them come to about one of theirs. */
const cost = (chars: number) => `about ${Math.max(100, Math.round(Math.min(chars, MAX_SENT) / 400) * 100).toLocaleString("en-US")} tokens`;

/** What an agent gets of a box by itself, in a word or two and in a sentence. `all`: what "All of it" gives, for a text. */
export function givesOf(item: Item, changed = false, had = false): { say: string; more: string; all?: string; /** There is nothing to leave out. */ least?: boolean } {
  if (item.kind === "image") return item.gives === "name" ? { say: "only the name", more: "This picture is too big for agents", least: true } : { say: "picture", more: "The agent sees the picture" };
  if (item.kind === "link" && !item.file) return item.reading && !item.reading.problem ? { say: "reading…", more: "The text of the page goes along once it is here" } : { say: "only the address", more: "The page was not read", least: true };
  if (item.kind === "file" && !wordsRef(item)) return item.reading && !item.reading.problem ? { say: "reading…", more: "Its text goes along once it is here" } : { say: "only the name", more: "Its content cannot be read", least: true };
  const chars = charsOf(item);
  const all = `${chars > MAX_SENT ? `the first ${MAX_SENT.toLocaleString("en-US")} characters, ` : ""}${cost(chars)}`;
  if (had) return { say: "had a preview", more: "The agent has a preview of it and opens what it needs. Nothing more goes along", all };
  if (changed) return { say: "what changed", more: "The agent has an earlier version. It gets the changed lines, or as much as of a new box when much is different", all };
  return chars > SHORT ? { say: "preview", more: "The agent gets the start and the names of the sections, and opens what it needs", all } : { say: "full text", more: "The agent gets all of it, or a preview when very much goes along", all };
}

/** The same for a reference. */
function refGives({ what, gone, private: hidden, chars }: RefInfo, there: Item | undefined, changed = false, had = false): ReturnType<typeof givesOf> {
  if (gone) return { say: "that it is gone", more: "The original was removed, and the agent hears only that", least: true };
  if (hidden) return { say: "that it is private", more: "The agent hears that you have something private here, without its name", least: true };
  if (there) return changed ? { ...givesOf(there), say: "the new version" } : givesOf(there, false, had);
  if (what === "canvas") return { say: "an overview", more: "The agent gets the names of what is there, and opens what it needs" };
  const all = `${chars > MAX_SENT ? `the first ${MAX_SENT.toLocaleString("en-US")} characters, ` : ""}${cost(chars)}`;
  if (had) return { say: "had a preview", more: "The agent has a preview of it and opens what it needs. Nothing more goes along", all };
  return what === "answer" && chars <= SHORT
    ? { say: "full text", more: "The agent gets all of this answer, and the names of what is around it", all }
    : { say: changed ? "a new preview" : "preview", more: "The agent gets the questions, the latest answer and the names of what is around it, and opens what it needs", all };
}

/** Says how much of a box goes along. A click opens the choice. */
function Gives({ item, gives: { say, more, all }, amount, changed, had, choose }: { item: Item; gives: ReturnType<typeof givesOf>; amount?: Amount; changed?: boolean; had?: boolean; choose(amount: Amount | undefined): void }) {
  const now = amount === "name" ? "only the name" : amount === "all" && all ? "all of it" : say;
  const about = amount === "name" ? `Only the name goes along.${item.private || item.kind === "image" ? "" : " The agent can still open it."}` : amount === "all" && all ? `All of it goes along: ${all}.${changed ? " Only the changed lines when the agent has the rest." : ""}` : `${more}.`;
  return (
    <span className="gv" title={`${about} Click to choose`}>{now}
      <select aria-label={`How much of ${item.title} goes along`} value={amount === "all" && !all ? "" : (amount ?? "")} onChange={(event) => choose((event.target.value || undefined) as Amount | undefined)}>
        <option value="">By itself ({had ? "nothing more" : say})</option>
        {all && <option value="all">All of it ({all})</option>}
        {!had && <option value="name">Only the name</option>}
      </select>
    </span>
  );
}

/**
 * What goes with the next question, above the field, and how much of it. `fixed`: these go by themselves, because the
 * agent made them. `had`: the agent has a preview, and the user may still want all of it to go. `named`: what the user chose for each, which `choose` changes.
 */
export function Attached({ ids, changed, had, fixed, named, choose, detach }: { ids: string[]; changed?: ReadonlySet<string>; had?: ReadonlySet<string>; fixed?: ReadonlySet<string>; named: string[]; choose: (id: string, amount: Amount | undefined) => void; detach: (id: string) => void }) {
  const items = useItems();
  const refs = useContext(RefsContext);
  if (!ids.length) return null;
  return (
    <div className="att" role="group" aria-label="Goes with the next question">
      {ids.map((id) => {
        const item = items.get(id);
        if (!item) return null;
        const own = !fixed?.has(id);
        const before = had?.has(id);
        const chosen = own ? amountOf(named, id) : undefined;
        // It has more than the name already.
        const amount = before && chosen === "name" ? undefined : chosen;
        const info = item.kind === "ref" ? refs.get(id) : undefined;
        const to = info && targetOf(item.text);
        const gives = info ? refGives(info, to && "box" in to ? items.get(to.box) : undefined, changed?.has(id), before) : givesOf(item, changed?.has(id), before);
        const { say, more, least } = gives;
        return (
          <span className="ac" key={id}><Icon name={ICON[item.kind]} /><span title={item.title}>{item.title}</span>
            {own && (amount === "name" || !least) ? <Gives item={item} gives={gives} amount={amount} changed={changed?.has(id)} had={before} choose={(next) => choose(id, next)} /> : <small title={more}>{say}</small>}
            {own && <button type="button" className="ib" onClick={() => detach(id)} aria-label={`Disconnect ${item.title}`} title={lasts(item) ? "Disconnect this, also from later questions" : "Do not send this"}><Icon name="close" /></button>}</span>
        );
      })}
    </div>
  );
}

/** What a question was sent with, what it said about pinned boxes, and what its agent read only in part. */
export function Used({ used = [], told = [], seen = [] }: { used?: UsedItem[]; told?: Told[]; seen?: SeenItem[] }) {
  const act = useCommands();
  const items = useItems();
  // Both are told, but "not any more" may not look like a pin.
  const [pinned, gone] = [told.filter((one) => !one.gone), told.filter((one) => one.gone)];
  const list = (say: string, some: Told[]) => (some.length ? `${say}:\n${some.map((one) => one.title).join("\n")}` : "");
  /** What it opened by itself. What it read all of shows with its steps, as before. */
  const opened = seen.filter((one) => one.title !== undefined && readOf(one) && !used.some((it) => it.id === one.id));
  if (!used.length && !told.length && !opened.length) return null;
  return (
    <div className="att">
      {used.map(({ id, kind, title, version, named, card }) => {
        const now = items.get(id);
        const note = !now || now.removed ? ", removed from the map" : now.version !== version ? ", changed since" : "";
        const part = partOf({ id, card }, seen);
        return <button className="ac" key={id} disabled={!now || now.removed} title={`${title}${note}${part ? `. ${part === "only a preview" ? "The agent got only a preview and opened nothing of it" : `The agent ${part}`}` : ""}`} onClick={() => act.select(id)}><Icon name={ICON[kind]} /><span>{title}</span>{part ? <small>{part}</small> : named && <small>only the name</small>}{note && <small>{note.slice(2)}</small>}</button>;
      })}
      {opened.map((one) => {
        const now = items.get(one.id);
        return <button className="ac" key={`seen ${one.id}`} disabled={now?.removed} title={`${one.title}. The agent ${readOf(one)}`} onClick={() => act.select(one.id)}><Icon name={now ? ICON[now.kind] : "agent"} /><span>{one.title}</span><small>{readOf(one)}</small></button>;
      })}
      {pinned.length > 0 && <small className="told" title={[list("Told that these are pinned", pinned.filter((one) => !one.changed)), list("Told that these pinned boxes changed", pinned.filter((one) => one.changed))].filter(Boolean).join("\n\n")}><Icon name="pin" />{pinned.length}</small>}
      {gone.length > 0 && <small className="told" title={list("Told that these are not pinned any more", gone)}>{gone.length} unpinned</small>}
    </div>
  );
}
const MAX_MENTIONS = 4;
/** The way to where something is used on other canvases, and to the notes that link to it. */
export function UsedOn({ id, uses, className = "what" }: { id: string; uses: readonly Use[]; className?: string }) {
  const act = useCommands();
  const notes = useLinked().mentions.get(id) ?? [];
  const [all, setAll] = useState(false);
  if (!uses.length && !notes.length) return null;
  const shown = all ? notes : notes.slice(0, MAX_MENTIONS);
  return (
    <div className={className}>
      {uses.map(({ id, canvas }) => <button className="chip br" key={id} title={`Go to where this is used on “${canvas}”`} onClick={() => act.select(id)}><span>Used on {canvas}</span></button>)}
      {shown.map(({ id, title }) => <button className="chip br" key={id} title={`Go to the note “${title}”, which links to this`} onClick={() => act.select(id)}><span>Mentioned in {title}</span></button>)}
      {notes.length > shown.length && <button className="chip br" onClick={() => setAll(true)}><span>{notes.length - shown.length} more</span></button>}
    </div>
  );
}

/** A button that opens the system's file window. */
export function PickFiles({ take, className, label, children }: { take: (files: File[]) => void; className?: string; label: string; children?: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => input.current!.click()} aria-label={children ? undefined : label} title={label}><Icon name="clip" />{children}</button>
      <input ref={input} type="file" name="files" multiple hidden onChange={(event) => { take([...event.target.files!]); event.target.value = ""; }} />
    </>
  );
}
