import { boxOf } from "../amount.ts";
import { useFirstModel, NodeSettings } from "./picker.tsx";
import { apart } from "./quote.ts";
import { flushSync } from "react-dom";
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ConversationInfo, Exchange, NodeLayout } from "../shared.ts";
import { useCommands, useViewing } from "./commands.ts";
import { AskButton, Composer, ExchangeView, useAsking, useDraft, useFollow, useNamed } from "./exchange.tsx";
import { Attached, ItemsContext, Private, Pin, useDue, UsedOn } from "./item.tsx";
import { USUAL, WAITS, WIDTH, zIndexOf } from "./layout.ts";
import { LockMark, MoreButton, RemoveButton } from "./menu.tsx";
import { nameOf, statusOf } from "./model.ts";
import { lasts } from "../path.ts";
import { useUses } from "./refs.ts";
import { Icon, Markdown } from "./parts.tsx";
import { keptFolds } from "./places.ts";
import { useSlash } from "./skills.tsx";
import { TallHandle, whole } from "./tall.tsx";

export type Blank = { id: string; from?: string; label: string; at?: { x: number; y: number }; /** Its layer, when it was put on another box. */ z?: number; items?: string[]; /** Of these, the references that were made for it. */ made?: string[]; quote?: string; edit?: boolean; /** It goes on from an answer on another canvas. */ here?: boolean; /** What it says about itself. */ about?: string };

/** Whether there is a summary of all that was said. */
const summed = (summary: ConversationInfo["summary"], last?: Exchange) => !!summary && summary.upTo === last?.id;

/** What a collapsed box shows: the newest question and how its answer starts, formatted. Only to look at, so it can be dragged anywhere. */
const Glimpse = memo(function Glimpse({ last, title, summary }: { last?: Exchange; title: string; summary?: ConversationInfo["summary"] }) {
  const answer = last?.parts.findLast((part) => part.type === "text" && part.text.trim());
  const text = answer?.type === "text" ? answer.text.trim() : "";
  // Whole lines, so no link or table row is cut in half.
  const start = text.length > 3000 ? text.slice(0, Math.max(text.lastIndexOf("\n", 3000), 0) || 3000) : text;
  // An unnamed conversation is called after its first question.
  const said = last && apart(last.question).said;
  const repeats = said?.replace(/\s+/g, " ").trim().startsWith(title.replace(/…$/, "").trim());
  if (summed(summary, last)) return <div className="sum" inert><Markdown text={summary!.text} /></div>;
  return (
    <div className="look" inert>
      {last && !repeats && <p className="q">{said}</p>}
      {start && <Markdown text={start} />}
    </div>
  );
});

/** One conversation on the map: a title, and either its last words or all of it. */
export const Node = memo(function Node({ conversation, exchanges, branches, layout, x, y, z, hidden, calm, active, lit, known, hue, covered, focus, onBranch, origin, originOn }: {
  conversation: ConversationInfo;
  exchanges: Exchange[];
  branches: Map<string, ConversationInfo[]>;
  layout?: NodeLayout;
  x: number;
  y: number;
  /** Its layer, also while it is dragged. */
  z?: number;
  hidden: boolean;
  /** Controls come only when they are wanted, and float beside the box. */
  calm: boolean;
  active: boolean;
  /** The current conversation knows some of this. */
  lit: boolean;
  /** The exchanges the current conversation knows, when that should show here. */
  known?: Set<string>;
  hue?: string;
  /** The reader is open over the map. */
  covered: boolean;
  focus: boolean;
  onBranch: (exchange: string, edit?: string) => void;
  /** The conversation this one branched off from. */
  origin?: ConversationInfo;
  /** The name of the canvas that it is on, when that is another one. */
  originOn?: string;
}) {
  const uses = useUses(conversation.id);
  const act = useCommands();
  const viewing = useViewing();
  const { id } = conversation;
  const open = layout?.open ?? true;
  const [folds, setFolds] = useState<Record<string, boolean>>(() => keptFolds.get(id) ?? {});
  useEffect(() => void keptFolds.set(id, folds), [id, folds]);
  const [renaming, setRenaming] = useState(false);
  const [setting, setSetting] = useState(false);
  const closeSettings = useCallback(() => setSetting(false), []);
  const root = useRef<HTMLElement>(null);
  // From the menu, which belongs to the map.
  useEffect(() => {
    const ask = (event: Event) => ((event as CustomEvent<string>).detail === "rename" ? setRenaming(true) : setSetting((open) => !open));
    root.current!.addEventListener("wanderful:change", ask);
    return () => root.current?.removeEventListener("wanderful:change", ask);
  }, []);
  const { box, onScroll, atEnd } = useFollow(exchanges, open);
  // A link to one answer opens it and brings it to the top.
  useEffect(() => {
    const show = (event: Event) => {
      const answer = (event as CustomEvent<string>).detail;
      atEnd.current = false;
      flushSync(() => setFolds((old) => ({ ...old, [answer]: true })));
      const [view, row] = [box.current, box.current?.querySelector(`[data-ex="${CSS.escape(answer)}"]`)];
      if (!view || !row) return;
      const [from, to] = [view.getBoundingClientRect(), row.getBoundingClientRect()];
      // The map can be zoomed.
      view.scrollTop += ((to.top - from.top) * view.offsetHeight) / from.height;
    };
    root.current!.addEventListener("wanderful:answer", show);
    return () => root.current?.removeEventListener("wanderful:answer", show);
  }, []);
  const status = statusOf(conversation, exchanges);
  const title = nameOf(conversation);
  const rename = (name: string) => {
    setRenaming(false);
    if (name.trim() && name.trim() !== conversation.name) act.rename(id, name);
  };
  const busy = status.kind === "working" || status.kind === "asking";
  const { asked, setAsked, toggle } = useAsking(active);
  const waits = useDue(id).some((one) => !one.had);
  const [draft] = useDraft(id);
  /** The question row shows without a tap only when it holds something: words, what goes along, or Stop. */
  const needed = (!viewing && active && (waits || !exchanges.length || !!draft || !!localStorage.getItem(`draft:${id}`))) || ((open || active) && busy);
  const asking = !covered && (asked || needed);
  const composer = (sent?: () => void) => {
    const field = <Composer conversation={conversation} working={busy} focus={focus && !exchanges.length} asked={asked} sent={() => { setAsked(true); sent?.(); }} />;
    // The attachments and field float together, outside the measured box.
    return calm ? <div className="qa">{field}</div> : field;
  };
  // A summary is short, so a collapsed box is as high as all of it, also one that was given a height before.
  const lowH = summed(conversation.summary, exchanges.at(-1)) ? undefined : layout?.lowH;
  const expand = () => (viewing || layout?.locked ? act.openReader(id) : act.arrange([{ ...layout, id, open: true }]));
  const statusLine = <span className={`ns ${status.kind}`}>{status.kind === "working" && <i className="spin" />}{status.label}</span>;
  return (
    <section ref={root}
      className={`node ${open ? "" : "low"} ${active ? "on" : ""} ${lit ? "lit" : ""} ${layout?.locked ? "locked" : ""}`} data-node={id} data-words="" data-branch={conversation.from ? "" : undefined} tabIndex={-1} aria-label={`${title}. ${status.label}`} aria-current={active || undefined}
      style={{ left: x, top: y, zIndex: status.kind === "asking" ? WAITS : zIndexOf(z), width: (open ? layout?.w : layout?.lowW) ?? WIDTH, height: open ? (layout?.roomy ? layout.h : undefined) : lowH, maxHeight: open && !layout?.roomy ? (layout?.h ?? USUAL) : undefined, visibility: hidden ? "hidden" : undefined, ["--bc" as string]: hue }}
    >
      <header className="hd" data-drag={id} onDoubleClick={() => !renaming && act.openReader(id)}>
        <Icon name={conversation.from ? "branch" : "agent"} />
        {renaming && !viewing ? (
          <input className="ren" name="name" aria-label="Name" defaultValue={conversation.name} autoFocus onFocus={(event) => event.target.select()}
            onBlur={(event) => rename(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") rename(event.currentTarget.value); if (event.key === "Escape") { event.stopPropagation(); setRenaming(false); } }} />
        ) : (
          <button className="nt" data-node-title={id} title={title} onClick={() => act.select(id)}>{title}</button>
        )}
        {open && conversation.pinned && <Pin id={id} />}
        {conversation.private && <Private />}
        {open && statusLine}
        {open && conversation.mode !== "ask" && <button className="md" disabled={viewing} onClick={() => setSetting(true)} title={`${MODE_SAYS[conversation.mode]} Click to change`} aria-label={`${MODE_SAYS[conversation.mode]} Change`}>{conversation.mode}</button>}
        <span className="hb">
          {!open && conversation.pinned && <Pin id={id} />}
          {layout?.locked ? <LockMark title={title} layout={layout} /> : <RemoveButton title={title} remove={() => act.remove(id)} />}
          <MoreButton title={title} />
          {open && <AskButton title={title} on={asking} toggle={() => { toggle(); if (!active) act.select(id); }} />}
          {!layout?.locked && <button className={`ib fold ${open ? "op" : ""}`} onClick={() => act.arrange([{ ...layout, id, open: !open }])} aria-expanded={open} aria-label={open ? "Collapse" : "Expand"} title={open ? "Collapse" : "Expand"}><Icon name="chev" /></button>}
          {(open || viewing) && <button className="ib" onClick={() => act.openReader(id)} aria-label={`Open ${title} full screen`} title="Open full screen"><Icon name="full" /></button>}
        </span>
      </header>
      {setting && !viewing && <NodeSettings name={title} conversation={conversation} close={closeSettings} />}
      {open ? (
        <>
          <div className="sc" {...whole()} ref={box} onScroll={onScroll}>
            {origin && <div className="acts brs"><button className="chip br" title={`Go to “${nameOf(origin)}”, where this branched off`} onClick={() => act.select(origin.id)}><Icon name="back" /><span>{nameOf(origin)}{originOn && `, on ${originOn}`}</span></button></div>}
            {uses.length > 0 && <div className="acts brs"><UsedOn uses={uses} /></div>}
            {exchanges.length === 0 && <p className="empty">Ask something about this project. The agent can read its files. It asks you before it changes a file or runs a command.</p>}
            {exchanges.map((item, index) => {
              const shown = folds[item.id] ?? (index === exchanges.length - 1 || !item.closed);
              return (
                <ExchangeView key={item.id} item={item} open={shown} toggle={() => setFolds({ ...folds, [item.id]: !shown })}
                  branches={branches.get(item.id)} known={!known || known.has(item.id)} onBranch={onBranch} own />
              );
            })}
          </div>
          <TallHandle id={id} title={title} layout={layout} />
          {active && <Notes conversation={conversation} known />}
          {asking && composer()}
          <div className="rz" data-size={id} />
        </>
      ) : (
        <>
          <div className={`med ${lowH ? "sized" : ""}`} data-drag={id} onDoubleClick={expand}><Glimpse last={exchanges.at(-1)} title={title} summary={conversation.summary} />{(calm || !asking || busy) && <>{statusLine}{conversation.mode !== "ask" && <span className="ns may" title={MODE_SAYS[conversation.mode]}> · {conversation.mode}</span>}</>}</div>
          {asking && composer(expand)}
          <div className={`rz ${summed(conversation.summary, exchanges.at(-1)) ? "side" : ""}`} data-size={id} />
        </>
      )}
    </section>
  );
});

const MODE_SAYS = { edits: "File changes are allowed here.", auto: "Auto: file changes run, and a checker decides about commands." };
/** What to know before asking more in a conversation. `known`: the header says already what is allowed. */
export function Notes({ conversation, known }: { conversation: ConversationInfo; known?: boolean }) {
  const act = useCommands();
  if (useViewing()) return null;
  return (
    <>
      {conversation.instructionsChanged && <div className="note calm" title="Nothing breaks if you leave it. The new ones count from your next question, and what was said here stays. New conversations have them already."><span>Skills, plugins or the project's instructions changed. This conversation still uses the earlier ones.</span><button className="chip" onClick={() => act.useNewInstructions(conversation.id)}>Use the new ones</button></div>}
      {!known && conversation.mode !== "ask" && <div className="note calm"><span>{MODE_SAYS[conversation.mode]}</span><button className="chip" onClick={() => act.setMode(conversation.id, "ask")}>Ask me again</button></div>}
    </>
  );
}

type BlankParts = { blank: Blank; x: number; y: number; drop: (sent: boolean) => void; detach: (item: string) => void };

/** The first question of a conversation that is not there yet. Nothing is stored until it is sent. */
function useBlank({ blank, x, y, drop }: BlankParts, sent?: () => void) {
  const act = useCommands();
  const [text, setText] = useDraft(`blank:${blank.id}`);
  const { named, set: setNamed, choose } = useNamed(blank.id);
  const [sending, setSending] = useState(false);
  const items = useContext(ItemsContext);
  const { picked, row } = useFirstModel(blank.from);
  const end = (sent: boolean) => {
    setText("");
    setNamed([]);
    drop(sent);
  };
  const discard = () => end(false);
  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    // The branch keeps this id, so sending it again after a lost reply does not make a second one.
    if (await act.branch({ id: blank.id, from: blank.from, here: blank.here, quote: blank.quote, question: text, questionId: `${blank.id}-1`, items: blank.items, named: named.filter((one) => blank.items?.includes(boxOf(one))), model: picked }, { x, y, z: blank.z })) {
      sent?.();
      end(true);
      // The conversation has the draft's id. Its notes stay attached, and so does what was chosen for them.
      setNamed(named.filter((one) => blank.items?.includes(boxOf(one)) && items.has(boxOf(one)) && lasts(items.get(boxOf(one))!)));
    } else setSending(false);
  };
  return { named, choose, text, setText, sending, discard, send, row, title: blank.here ? "Continue here" : blank.from ? "New branch" : "New conversation", about: blank.edit ? "The old answer and its branches stay as they are." : blank.about, from: blank.from && `From “${blank.label}”` };
}

function BlankForm({ of: { text, setText, sending, send, row }, field, onEscape }: { of: ReturnType<typeof useBlank>; field: React.RefObject<HTMLTextAreaElement | null>; onEscape: (event: React.KeyboardEvent) => void }) {
  const slash = useSlash(text, setText, field);
  return (
    <form className="cp bf" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <textarea ref={field} rows={2} name="question" aria-label="First question" placeholder="What do you want to explore?" value={text} onChange={(event) => setText(event.target.value)} {...slash.field}
        onKeyDown={(event) => {
          if (slash.keys(event)) return;
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); }
          if (event.key === "Escape") onEscape(event);
        }} />
      {slash.list}
      <div className="bb">{row || <span className="fm" />}<button className="go" aria-label="Send" title="Send" disabled={!text.trim() || sending}><Icon name="send" /></button></div>
    </form>
  );
}

/** A draft on the map. */
export function BlankNode({ hidden, enlarge, ...parts }: BlankParts & { hidden: boolean; enlarge: () => void }) {
  const { blank, x, y, detach } = parts;
  const draft = useBlank(parts);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!hidden) field.current?.focus({ preventScroll: true });
  }, [hidden]);
  return (
    <section className="node draft" data-node={blank.id} style={{ left: x, top: y, zIndex: WAITS, width: WIDTH, visibility: hidden ? "hidden" : undefined }} aria-label={draft.title}>
      <header className="hd" data-drag={blank.id} onDoubleClick={enlarge}>
        <Icon name={blank.from ? "branch" : "agent"} /><strong className="nt" title={draft.from}>{draft.title}</strong>
        <button className="ib" onClick={enlarge} aria-label={`Open ${draft.title} full screen`} title="Open full screen"><Icon name="full" /></button>
        <button className="ib" onClick={draft.discard} aria-label="Discard" title="Discard"><Icon name="close" /></button>
      </header>
      {draft.about && <div className="med"><p>{draft.about}</p></div>}
      <Attached ids={blank.items ?? []} named={draft.named} choose={draft.choose} detach={detach} />
      <BlankForm of={draft} field={field} onEscape={(event) => { if (draft.text) return; event.stopPropagation(); draft.discard(); }} />
    </section>
  );
}

/** A draft over the whole map. Once it is sent, the conversation takes its place. */
export function BlankReader({ close, ...parts }: BlankParts & { close: () => void }) {
  const act = useCommands();
  const draft = useBlank(parts, () => act.openReader(parts.blank.id));
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), []);
  return (
    <section className="reader" aria-label={draft.title} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
      <header className="rh">
        <nav aria-label="Path"><span><button aria-current>{draft.title}</button></span></nav>
        <button className="ib" onClick={close} aria-label="Back to the map" title="Back to the map"><Icon name="close" /></button>
      </header>
      <div className="rs"><div className="col">{draft.about && <p className="empty">{draft.about}</p>}</div></div>
      <Attached ids={parts.blank.items ?? []} named={draft.named} choose={draft.choose} detach={parts.detach} />
      <BlankForm of={draft} field={field} onEscape={() => {}} />
    </section>
  );
}
