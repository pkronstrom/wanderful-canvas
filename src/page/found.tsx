import { isSketch } from "./sketch.tsx";
import { isPage } from "./web.tsx";
import { useEffect, useState } from "react";
import { type FileRef, isPdf, isTextFile, type Item, type PluginInfo, wordsRef } from "../shared.ts";
import { bytesOf } from "./api.ts";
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
