import { isSketch } from "./sketch.tsx";
import { isPage } from "./web.tsx";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { allowsOf, type Help, helpFor } from "../plugin-state.ts";
import { type FileRef, isPdf, isTextFile, type Item, type PluginHelp, type PluginInfo, wordsRef } from "../shared.ts";
import { bytesOf, get, post } from "./api.ts";
import { useCommands, useViewing } from "./commands.ts";
import { Markdown } from "./parts.tsx";
import { pluginFor } from "./plugin.tsx";
import { beginning, factsInLines, underCard, withoutHead } from "./preview.ts";
import { Sound } from "./sound.tsx";
import { FewRows, useTable, WholeTable } from "./table.tsx";

/** Larger ones would make the page slow. */
const MAX_SHOWN = 2_000_000;
/** What is shown is the file itself, and not what somebody took from it. */
const isItself = (item: Item) => isTextFile(item) && wordsRef(item) === item.file;
/** A file that is text itself, as the app saw when it was added. */
const isText = (item: Item) => isItself(item) && item.file!.size <= MAX_SHOWN;
/** The text of a link, a PDF, a recording or a text file. */
export const textRef = (item: Item) => (isItself(item) && !isText(item) ? undefined : wordsRef(item));
/** Code, tables of data and the like are shown letter by letter. */
const isPlain = (item: Item) => isText(item) && !/\.(md|markdown)$/i.test(item.title) && !/markdown/i.test(item.file!.mime);
const Words = ({ item, text }: { item: Item; text: string }) => <div className="nv still" data-passage={item.id}>{isPlain(item) ? <pre className="ft">{text}</pre> : <Markdown text={item.kind === "link" ? factsInLines(text) : text} />}</div>;
/** Boxes that open over the whole page. A plugin may show a file that is too large as text. */
export const canOpen = (item: Item, plugins: readonly PluginInfo[]) => item.kind === "note" || (item.kind === "image" && !!item.file) || isSketch(item) || isPage(item) || isPdf(item) || !!textRef(item) || !!pluginFor(item, plugins);
/** What the menu offers for the text of a link or a PDF: to get it, or a newer one of a link. */
export const textChoice = (item: Item) => (item.reading ? undefined : item.kind === "link" ? (item.file ? "Get the text again" : "Get the text") : isPdf(item) && !item.small ? "Get the text" : undefined);

function useText(ref: FileRef | undefined): { text?: string; failed?: boolean } {
  const [got, setGot] = useState<{ hash: string; text?: string; failed?: boolean }>();
  const hash = ref?.hash;
  useEffect(() => {
    if (!hash) return;
    let gone = false;
    bytesOf(hash).then((bytes) => !gone && setGot({ hash, text: new TextDecoder().decode(bytes) }), () => !gone && setGot({ hash, failed: true }));
    return () => { gone = true; };
  }, [hash]);
  return got && got.hash === hash ? got : {};
}

/** Under a card: whether its text is being fetched, what went wrong, and the way to all of it. The preview of a page is smaller: it opens like any box. */
export function LinkState({ item }: { item: Item }) {
  const act = useCommands();
  return <><Reading item={item} /><Sound item={item} />{textRef(item) && (!item.card?.page || item.sound?.said) && <p className="what"><button className="lk" onClick={() => act.openReader(item.id)}>{item.sound?.said ? "Read what is said" : "Read the text"}</button></p>}</>;
}
export function Reading({ item }: { item: Item }) {
  const act = useCommands();
  const viewing = useViewing();
  if (!item.reading) return null;
  if (!item.reading.problem) return <p className="what" role="status">Getting the text…</p>;
  return <p className="what" role="alert">{item.reading.problem} {!viewing && <button className="lk" onClick={() => act.readItem(item.id)}>Try again</button>}</p>;
}

type Helping = { at: ReadonlyMap<string, Help>; take(help: Help, item: string): Promise<void>; never(kind: string): void };
/** `items`: of the canvas that is shown. */
export function useHelp(items: readonly Item[] | undefined, plugins: readonly PluginInfo[] | undefined, set: (all: PluginInfo[]) => void, readLink: (id: string) => void, fail: (error: unknown) => void): Helping {
  const [help, setHelp] = useState<PluginHelp>();
  // What is on and what is on the shelf change together.
  useEffect(() => { if (plugins) get<PluginHelp>("plugins/help").then(setHelp, () => {}); }, [plugins]);
  const at = useMemo(() => {
    const newest = new Map<string, [string, Help]>();
    if (help && plugins) for (const item of items ?? []) { const found = helpFor(item, plugins, help); if (found) newest.set(`${found.plugin.id} ${found.kind}`, [item.id, found]); }
    return new Map(newest.values());
  }, [items, plugins, help]);
  const take = useCallback(async ({ plugin }: Help, item: string) => {
    try {
      await (plugin.installed ? post(`plugins/${plugin.id}/set`, { enabled: true }) : post(`plugins/${plugin.id}/install`));
      set(await get<PluginInfo[]>("plugins"));
      if (plugin.sites.length) readLink(item); // files are read by themselves
    } catch (error) {
      fail(error);
    }
  }, [set, readLink, fail]);
  const never = useCallback((kind: string) => void post<PluginHelp>("plugins/help", { kind }).then(setHelp, fail), [fail]);
  return useMemo(() => ({ at, take, never }), [at, take, never]);
}
/** The plugins that could help, each at one box: a canvas with forty links of one kind does not say it forty times. */
export const HelpContext = createContext<Helping>({ at: new Map(), take: async () => {}, never: () => {} });
/** A line that offers one. The click is the same yes as in Settings, so what it reaches stands beside it. */
export function Offered({ id }: { id: string }) {
  const { at, take, never } = useContext(HelpContext);
  const [busy, setBusy] = useState(false);
  const viewing = useViewing();
  const help = at.get(id);
  if (!help || viewing) return null;
  const { plugin, kind } = help;
  const [link, shows] = [plugin.sites.includes(kind), plugin.opens.includes(kind)];
  const allows = allowsOf(plugin);
  return (
    <div className="what sug">{link ? `The plugin ${plugin.name} is made for links like this. ` : `The plugin ${plugin.name} can ${shows ? "show" : "read"} this. `}{allows.length > 110 ? <details><summary>What it may do</summary>{allows}</details> : allows}{" "}
      <button className="lk" disabled={busy} onClick={() => { setBusy(true); void take(help, id).finally(() => setBusy(false)); }}>Turn on</button>{" "}
      <button className="lk" onClick={() => never(kind)}>Not for {kind}</button></div>
  );
}

/** What was found behind a link, in a PDF or in a text file: its beginning, and what can be done when there is nothing. */
export function Found({ item }: { item: Item }) {
  const act = useCommands();
  const ref = textRef(item);
  const { text, failed } = useText(ref);
  const table = useTable(item, text);
  const state = <Reading item={item} />;
  if (item.reading && !item.reading.problem) return state;
  // Its text can be got from the menu. What agents get is said where it is attached.
  if (!ref) return state;
  if (text === undefined) return <p className="what">{failed ? "This text could not be loaded." : "Loading the text…"}</p>;
  if (table) return <FewRows table={table} more={<button className="lk" onClick={() => act.openReader(item.id)}>Open the table</button>} />;
  const start = beginning(isText(item) ? text : withoutHead(text));
  return (
    <>
      {state}
      {start.text && <Words item={item} text={start.text} />}
      {start.more && <p className="what"><button className="lk" onClick={() => act.openReader(item.id)}>Read all</button></p>}
    </>
  );
}

/** The whole text of a link, a PDF or a text file. */
export function WholeText({ item }: { item: Item }) {
  const { text, failed } = useText(textRef(item));
  const table = useTable(item, text);
  const [plain, setPlain] = useState(false);
  if (table && !plain) return <WholeTable key={item.file!.hash} item={item} table={table} plain={() => setPlain(true)} />;
  if (table) return <><div className="tt"><button className="chip" onClick={() => setPlain(false)}>As a table</button></div><Words item={item} text={text!} /></>;
  if (item.card && text !== undefined) {
    const { facts, rest } = underCard(text, item.card.summary ?? "");
    return <div className="nv still" data-passage={item.id}>{facts && <details className="aboutit"><summary>More about this text</summary><Markdown text={facts} /></details>}<Markdown text={rest} /></div>;
  }
  return text === undefined ? <p className="what">{failed ? "This text could not be loaded." : "Loading the text…"}</p> : <Words item={item} text={text} />;
}
