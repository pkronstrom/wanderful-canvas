import { createContext, type CSSProperties, type FormEvent, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Init, Look, Said } from "../plugin-api.ts";
import { type Exchange, isMarked, isTextFile, type Item, MAX_DATA, type PluginInfo, viewOf } from "../shared.ts";
import { shapeOf } from "../plugin-state.ts";
import { bytesOf, get, messageOf, post } from "./api.ts";
import { useCommands, useViewing } from "./commands.ts";
import { Keeper, type Told } from "./keeper.ts";
import { Icon } from "./parts.tsx";
import { MOST, proposalOf } from "./proposal.ts";
import { quoted, sourced } from "./quote.ts";

export const PluginsContext = createContext<readonly PluginInfo[]>([]);
/** The plugin that shows this box, when there is one and it is on. A file too big to save again is shown as text, unless the plugin only reads it. */
export const pluginFor = (item: Item, all: readonly PluginInfo[]): PluginInfo | undefined =>
  item.kind === "note" ? (item.problem ? undefined : all.find((one) => one.enabled && one.notes && isMarked(one.notes, item.text))) : isTextFile(item) && !item.problem ? all.find((one) => one.enabled && item.file!.size <= (viewOf(one, item.title)?.most ?? -1)) : undefined;
/** Notes that the user wants to see as plain text, in this browser. */
const watchers = new Set<() => void>();
const watch = (tell: () => void) => (watchers.add(tell), () => void watchers.delete(tell));
export const isPlain = (id: string) => localStorage.getItem(`plain:${id}`) !== null;
export function setPlain(id: string, plain: boolean): void {
  try { plain ? localStorage.setItem(`plain:${id}`, "1") : localStorage.removeItem(`plain:${id}`); } catch {}
  for (const tell of watchers) tell();
}
export function usePlugin(item: Item): PluginInfo | undefined {
  const plain = useSyncExternalStore(watch, () => item.kind === "note" && isPlain(item.id));
  const plugin = pluginFor(item, useContext(PluginsContext));
  return plain ? undefined : plugin;
}
/** Changes between the two ways to see a note that a plugin shows. */
export const plainChoice = (item: Item, all: readonly PluginInfo[]) => {
  const plugin = item.kind === "note" ? pluginFor(item, all) : undefined;
  const plain = isPlain(item.id);
  return plugin && { label: plain ? `Show with ${plugin.name}` : "Show as text", run: () => setPlain(item.id, !plain) };
};
/** The name of the content of a box: of its file, or of the words of a note. */
const contentOf = (item: Item) => item.file?.hash ?? item.stamp ?? "";

/** Width through height that a plugin told for its box, kept so that the box does not jump when it is drawn again. */
const shapes = new Map<string, number>();

const pages = new Map<string, Promise<string>>();
const pageOf = ({ id, version }: PluginInfo) => {
  const key = `${id} ${version}`;
  if (!pages.has(key)) pages.set(key, get<{ html: string }>(`plugins/${id}/page`).then(({ html }) => html, (error) => { pages.delete(key); throw error; }));
  return pages.get(key)!;
};
/** After a change in the settings, a plugin may be another one with the same name. */
export const forgetPages = () => pages.clear();

const COLOURS = ["sea", "ink", "mut", "line", "hair", "paper", "soft", "deep", "fill", "on", "mag", "grid"];
/** The colours are those of the place where it stands: a theme may give boxes others than the page. */
const lookOf = (at: Element): Look => {
  const style = getComputedStyle(at);
  return { dark: document.documentElement.hasAttribute("data-dark"), font: getComputedStyle(document.body).fontFamily, text: Number(style.getPropertyValue("--text")) || 1, colours: Object.fromEntries(COLOURS.map((name) => [name, style.getPropertyValue(`--${name}`).trim()])) };
};
type Shown = { item: Item; plugin: PluginInfo; large?: boolean; /** The chosen box. Only this one takes clicks, when the plugin can change it there. */ active?: boolean; exchanges?: readonly Exchange[] };
/** Whether a large file waits out of sight, or behind itself in full. Other files are always there. */
const isBig = (item: Item) => (item.file?.size ?? 0) > MAX_DATA;
/**
 * A box with a large file holds it only while it can be seen, because a canvas may have many of them. `covered`: it is open in full
 * just now, so the box under it needs no second copy.
 */
export function PluginCard({ covered, ...shown }: Shown & { covered?: boolean }) {
  const waits = isBig(shown.item) && !shown.large;
  const place = useRef<HTMLDivElement>(null);
  const inSight = useInSight(place, waits, covered);
  return waits && (covered || !inSight) ? <div className="pl" ref={place}><div className="far" /></div> : <PluginFrame {...shown} place={place} />;
}
/** Leaving counts after a while, so moving the canvas to and fro does not load everything again. */
const LEFT_AFTER = 5000;
function useInSight(place: { current: HTMLElement | null }, waits: boolean, covered?: boolean): boolean {
  const [inSight, setInSight] = useState(false);
  // The empty box and the one with the file are different elements, so each change looks at the other one.
  useEffect(() => {
    if (!waits || !place.current) return;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver((seen) => {
      clearTimeout(leaving);
      if (seen.at(-1)!.isIntersecting) setInSight(true);
      else leaving = setTimeout(() => setInSight(false), LEFT_AFTER);
    });
    observer.observe(place.current);
    return () => { clearTimeout(leaving); observer.disconnect(); };
  }, [waits, covered, inSight]);
  return inSight;
}
/**
 * A file that a plugin shows. The plugin runs in a sealed frame and talks to us through one port: we hold the file, ask
 * the web for it where the user allowed that, and send questions to agents only when the user presses our button.
 */
function PluginFrame({ item, plugin, large, active, exchanges = [], place }: Shown & { place: { current: HTMLDivElement | null } }) {
  const isNote = item.kind === "note";
  const readOnly = !isNote && viewOf(plugin, item.title)?.readOnly === true;
  const canSave = !readOnly && (!!large || !!plugin.small);
  /** The small one changes nothing before the user has chosen it. */
  const touched = useRef(!!large);
  if (active) touched.current = true;
  const words = useRef(item);
  words.current = item;
  /** What was last read or saved, so that a change in the small box can be undone. */
  const last = useRef<{ hash: string; text: string }>(undefined);
  const act = useCommands();
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort>(undefined);
  const [html, setHtml] = useState<{ version: string; text: string }>();
  const [ready, setReady] = useState(false);
  const [{ problem, unsaved }, setTold] = useState<Told>({});
  const [shape, setShape] = useState(() => shapes.get(item.id));
  const [selection, setSelection] = useState<{ label: string; text: string }>();
  const commands = useRef(act);
  commands.current = act;
  const [keeper] = useState(() => new Keeper({
    read: async (hash) => {
      const text = isNote ? words.current.text : new TextDecoder().decode(await bytesOf(hash));
      last.current = { hash, text };
      return text;
    },
    save: async (text, based) => {
      const done = await commands.current.saveData(item.id, text, based, plugin.id, !large && last.current?.hash === based ? last.current.text : undefined);
      if (done && done !== "conflict") last.current = { hash: done.hash, text };
      return done;
    },
    copy: (text) => {
      if (isNote) return commands.current.keepCopy(item.id, undefined, text);
      const end = plugin.opens.find((one) => item.title.toLowerCase().endsWith(one)) ?? "";
      return commands.current.keepCopy(item.id, `${item.title.slice(0, item.title.length - end.length)} (yours)${end}`, text);
    },
    show: (text, rev) => { setReady(true); port.current?.postMessage({ type: "data", text, rev }); },
    tell: (what) => setTold((old) => ({ ...old, ...what })),
    load: (slot) => { try { return JSON.parse(localStorage.getItem(`${slot}:${item.id}`) ?? "null") ?? undefined; } catch { return undefined; } },
    store: (slot, kept) => { try { kept ? localStorage.setItem(`${slot}:${item.id}`, JSON.stringify(kept)) : localStorage.removeItem(`${slot}:${item.id}`); } catch {} },
  }));
  useEffect(() => { if (canSave) keeper.resume(); }, []);
  const hash = contentOf(item);
  useEffect(() => void keeper.arrived(hash), [hash]);
  useEffect(() => {
    let gone = false;
    pageOf(plugin).then((text) => !gone && setHtml({ version: plugin.version, text }), (error) => !gone && setTold({ problem: messageOf(error) }));
    return () => void (gone = true);
  }, [plugin.id, plugin.version]);

  const proposal = useMemo(() => (large ? proposalOf(plugin.id, item.id, exchanges) : undefined), [large, plugin.id, item.id, exchanges]);
  const viewing = useViewing();
  const isNew = proposal && !viewing && localStorage.getItem(`proposal:${item.id}`) !== proposal.id;
  // Everything it sends is only data, and may be anything.
  const hear = (said: Said) => {
    if (said.type === "save" && readOnly) { if (large) setTold({ problem: `${plugin.name} only reads this kind of file, so this change was not saved.` }); return; }
    // In view mode it gets back what there is, so it does not show a change that is not kept.
    if ((viewing || !touched.current) && (said.type === "save" || said.type === "done")) { if (said.type === "save") port.current?.postMessage({ type: "data", text: keeper.text, rev: keeper.rev }); }
    else if (said.type === "save" && canSave && typeof said.text === "string") keeper.edited(said.text, said.rev);
    else if (said.type === "state" && large && typeof said.text === "string" && said.text.length <= MOST) { try { localStorage.setItem(`view:${item.id}`, said.text); } catch {} }
    else if (said.type === "selection" && typeof said.text === "string" && typeof said.label === "string") setSelection(said.text ? { label: said.label.slice(0, 200), text: tight(said.text.slice(0, MOST)) } : undefined);
    else if (said.type === "shape") {
      const now = large ? undefined : shapeOf(said.width, said.height);
      if (now) { shapes.set(item.id, now); setShape(now); }
    }
    else if (said.type === "done") { try { localStorage.setItem(`proposal:${item.id}`, String(said.proposal).slice(0, 100)); } catch {} }
    else if (said.type === "ask" && typeof said.what === "string") {
      const { id } = said;
      post(`plugins/${plugin.id}/ask/${encodeURIComponent(said.what)}`, { values: said.values }).then((answer) => port.current?.postMessage({ type: "answer", id, answer }), (error) => port.current?.postMessage({ type: "answer", id, error: messageOf(error) }));
    }
  };
  const latest = useRef(hear);
  latest.current = hear;
  const start = () => {
    port.current?.close();
    const channel = new MessageChannel();
    port.current = channel.port1;
    channel.port1.onmessage = ({ data }) => { if (data && typeof data === "object") latest.current(data as Said); };
    const may = Object.fromEntries(plugin.wants.filter((want) => want.on && want.address).map((want) => [want.name, hostOf(want.address!)]));
    const init: Init = { type: "init", large: !!large, canSave, readOnly, title: item.title, text: keeper.text, rev: keeper.rev, view: localStorage.getItem(`view:${item.id}`) ?? "", may, look: lookOf(frame.current!), proposal: isNew ? proposal : undefined };
    frame.current!.contentWindow!.postMessage(init, "*", [channel.port2]);
  };
  useEffect(() => {
    const ready = (event: MessageEvent) => { if (event.source && event.source === frame.current?.contentWindow && event.data === "ready") start(); };
    addEventListener("message", ready);
    return () => removeEventListener("message", ready);
  });
  useEffect(() => () => port.current?.close(), []);
  useEffect(() => { if (isNew) port.current?.postMessage({ type: "proposal", proposal }); }, [proposal?.id, viewing]);

  return (
    <div ref={place} className={`pl ${large ? "large" : canSave && active && !viewing ? "live" : ""}`} onDoubleClick={() => !large && act.openReader(item.id)}>
      {problem && <p className="what" role="alert">{problem}</p>}
      {unsaved && <p className="what" role="alert">Your last change is not saved. <button className="lk" onClick={() => keeper.again()}>Try again</button></p>}
      {html === undefined || !ready ? !problem && (isBig(item) ? <div className="far"><p className="what">Loading…</p></div> : <p className="what">Loading…</p>)
        // What is allowed is told at the start, so a change starts it again. So does a newer version.
        : <iframe key={`${html.version} ${JSON.stringify(plugin.wants)}`} ref={frame} src="/frame" title={`${item.title}, ${plugin.name}`} sandbox="allow-scripts" style={{ "--shape": large ? undefined : shape } as CSSProperties} tabIndex={large || (canSave && active && !viewing) ? 0 : -1} onLoad={() => frame.current?.contentWindow?.postMessage(html.text, "*")} />}
      {large && <AskAgent item={item} plugin={plugin} selection={selection} />}
    </div>
  );
}
/** No empty stretches, behind which something could go unseen. */
const tight = (text: string) => text.split("\n").filter((line, at, all) => line.trim() || (at > 0 && all[at - 1]!.trim())).join("\n");
export const hostOf = (address: string) => { try { return new URL(address.replace(/\{\w+\}/g, "x")).host; } catch { return ""; } };

/** Drawn by us, outside the frame: only the user's press here sends something to an agent. */
function AskAgent({ item, plugin, selection }: { item: Item; plugin: PluginInfo; selection?: { label: string; text: string } }) {
  const act = useCommands();
  const [text, setText] = useState("");
  const [look, setLook] = useState(false);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const pending = useRef<{ words: string; id: string }>(undefined);
  /** Since when it is what goes along. */
  const since = useRef(0);
  useLayoutEffect(() => { since.current = Date.now(); }, [selection?.text]);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    // The plugin could change it just before the press.
    const early = Date.now() - since.current < 1000;
    setChanged(early);
    if (early) return setLook(true);
    const question = selection ? `${quoted(selection.text)}\n${sourced(item.title, plugin.name)}\n\n${text.trim()}` : text.trim();
    if (pending.current?.words !== question) pending.current = { words: question, id: crypto.randomUUID() };
    setBusy(true);
    const { id } = pending.current;
    if (!(await act.branch({ id, question, questionId: `${id}-1`, items: [item.id], named: selection && [item.id] }))) setBusy(false);
  };
  return (
    <form className="pa" onSubmit={send}>
      {look && selection && <pre aria-label="What goes along">{selection.text}</pre>}
      <div><input name="ask" value={text} autoComplete="off" onChange={(event) => setText(event.target.value)} placeholder="Ask an agent about this" aria-label={`Ask an agent about ${item.title}`} />
        <button className="chip" disabled={!text.trim() || busy}><Icon name="send" />Send to agent</button></div>
      <p>Goes along: {selection ? <><button type="button" className="lk" aria-expanded={look} onClick={() => setLook(!look)}>{selection.label}</button></> : item.gives === "part" ? "the first 60,000 characters of the file" : "the whole file"}{selection && `, ${selection.text.length.toLocaleString("en")} characters`}</p>
      {changed && <p role="alert">What goes along has just changed. Look at it, then send again.</p>}
    </form>
  );
}
