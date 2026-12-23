import { isSketch } from "./sketch.tsx";
import { isPage } from "./web.tsx";
import { useEffect, useState } from "react";
import type { FileRef, Item } from "../shared.ts";
import { bytesOf } from "./api.ts";
import { useCommands } from "./commands.ts";
import { Markdown } from "./parts.tsx";
import { FewRows, useTable, WholeTable } from "./table.tsx";

export const isPdf = (item: Item) => item.kind === "file" && (/pdf$/i.test(item.file!.mime) || /\.pdf$/i.test(item.title));
/** Larger ones would make the page slow. */
const MAX_SHOWN = 2_000_000;
/** A file that is text itself, as the app saw when it was added. */
const isText = (item: Item) => item.kind === "file" && !isPdf(item) && item.gives !== "name" && item.file!.size <= MAX_SHOWN;
/** The text of a link, a PDF or a text file. */
export const textRef = (item: Item) => (item.kind === "link" || isText(item) ? item.file : isPdf(item) ? item.small : undefined);
/** Code, tables of data and the like are shown letter by letter. */
const isPlain = (item: Item) => isText(item) && !/\.(md|markdown)$/i.test(item.title) && !/markdown/i.test(item.file!.mime);
const Words = ({ item, text }: { item: Item; text: string }) => <div className="nv still" data-passage={item.id}>{isPlain(item) ? <pre className="ft">{text}</pre> : <Markdown text={text} />}</div>;
/** Boxes that open over the whole page. */
export const canOpen = (item: Item) => item.kind === "note" || isSketch(item) || isPage(item) || !!textRef(item);
/** Whether a link has text that can be fetched again. */
export const textAgain = (item: Item) => item.kind === "link" && !!item.file && !item.reading;
const PREVIEW = 300;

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

/** What was found behind a link, in a PDF or in a text file: its beginning, and what can be done when there is nothing. */
export function Found({ item }: { item: Item }) {
  const act = useCommands();
  const ref = textRef(item);
  const { text, failed } = useText(ref);
  const table = useTable(item, text);
  if (item.reading && !item.reading.problem) return <p className="what" role="status">Getting the text…</p>;
  const get = <button className="lk" onClick={() => act.readItem(item.id)}>{item.reading ? "Try again" : "Get the text"}</button>;
  const only = item.kind === "link" ? "The agent gets only the address." : "The agent gets only the name.";
  if (item.reading) return <p className="what" role="alert">{item.reading.problem} {!ref && only} {get}</p>;
  if (!ref) return <p className="what">{only} {get}</p>;
  if (text === undefined) return <p className="what">{failed ? "This text could not be loaded." : "Loading…"}</p>;
  if (table) return <FewRows table={table} more={<><button className="lk" onClick={() => act.openReader(item.id)}>Open the table</button>{item.gives === "part" && " The agent gets the first 60,000 characters, and can look up the rest."}</>} />;
  // The box shows the name and the address already.
  const parts = text.split("\n\n");
  const body = isText(item) ? text : parts.slice(!parts[0]!.startsWith("# ") ? 0 : /\nhttps:\/\/\S+$/.test(parts[1] ?? "") ? 2 : 1).join("\n\n");
  const end = body.length > PREVIEW ? Math.max(body.lastIndexOf("\n\n", PREVIEW), 1) > PREVIEW / 3 ? body.lastIndexOf("\n\n", PREVIEW) : Math.max(body.lastIndexOf(" ", PREVIEW), 1) : body.length;
  return (
    <>
      <Words item={item} text={`${body.slice(0, end)}${end < body.length ? " …" : ""}`} />
      {(end < body.length || item.gives === "part") && <p className="what">{end < body.length && <button className="lk" onClick={() => act.openReader(item.id)}>Read all</button>}{item.gives === "part" && " The agent gets the first 60,000 characters, and can look up the rest."}</p>}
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
  return text === undefined ? <p className="what">{failed ? "This text could not be loaded." : "Loading…"}</p> : <Words item={item} text={text} />;
}
