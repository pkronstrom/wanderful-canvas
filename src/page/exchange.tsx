import { lasts } from "../path.ts";
import { createContext, type FormEvent, memo, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { apart } from "./quote.ts";
import { flushSync } from "react-dom";
import type { ConversationInfo, Exchange } from "../shared.ts";
import { type Amount, boxOf, chosenIn, withAmount } from "../amount.ts";
import { useCommands, useViewing } from "./commands.ts";
import { Attached, PickFiles, Used, useDue, useItems } from "./item.tsx";
import { TOUCH } from "./look.ts";
import { Icon, type Mark, Parts } from "./parts.tsx";
import { AT_END } from "./places.ts";
import { useSlash } from "./skills.tsx";

const NONE: ConversationInfo[] = [];

/** One question with everything that came of it. It can be folded to one line. */
export const ExchangeView = memo(function ExchangeView({ item, open, toggle, branches = NONE, known = true, onBranch, own }: {
  item: Exchange;
  open: boolean;
  toggle: () => void;
  branches?: ConversationInfo[];
  /** Whether the current conversation knows this exchange. */
  known?: boolean;
  /** `edit`: from just before this question, with these words filled in. */
  onBranch?: (exchange: string, edit?: string) => void;
  /** It belongs to the conversation it is shown in, so it can be asked again there. */
  own?: boolean;
}) {
  const act = useCommands();
  const id = item.conversationId;
  const viewing = useViewing();
  const [wanted, setEditing] = useState(false);
  const editing = wanted && !viewing;
  const marks: Mark[] = branches.flatMap((branch) => (branch.from?.quote ? [{ conversation: branch.id, name: branch.name, quote: branch.from.quote }] : []));
  const markKey = JSON.stringify(marks);
  const stable = useRef({ key: "", marks });
  if (stable.current.key !== markKey) stable.current = { key: markKey, marks };
  const tags = branches.map((branch) => <button key={branch.id} className="chip br" title={`Go to “${branch.name}”`} onClick={() => act.select(branch.id)}><Icon name="branch" /><span>{branch.name}</span></button>);
  const { along, said } = apart(item.question);
  return (
    <article className={`ck ${open ? "op" : ""} ${known ? "" : "out"}`} data-ex={item.id} title={known ? undefined : "The current conversation does not know this"}>
      {wanted && <EditQuestion item={item} close={() => setEditing(false)} toBranch={onBranch && ((words) => { setEditing(false); onBranch(item.id, words); })} />}
      {!editing && <button className="row" onClick={toggle} aria-expanded={open}>
        <Icon name="chev" />
        <span className="t">{said}</span>
        {!open && item.state !== "finished" && <span className="cnt">{STATE[item.state]}</span>}
      </button>}
      {own && !editing && (item.closed || item.state === "failed") && <button className="ib ed" onClick={() => setEditing(true)} aria-label={`Edit “${said.slice(0, 60)}” and ask again`} title="Edit and ask again from here"><Icon name="edit" /></button>}
      {!open && tags.length > 0 && <div className="acts brs">{tags}</div>}
      {open && (
        <div className="bd" data-answer={item.closed && item.sent ? item.id : undefined}>
          {along && <details className="along"><summary title="What went along with the question">{along.split("\n")[0]}</summary><pre>{along}</pre></details>}
          {item.skill && <div className="att"><span className="ac" title={`The skill “${item.skill.name}” went along, ${item.skill.from === "project" ? "from this project" : "one of your own"}`}><Icon name="agent" /><span>{item.skill.name}</span><small>skill</small></span></div>}
          {(item.used || item.told || item.seen) && <Used used={item.used} told={item.told} seen={item.seen} />}
          <Parts parts={item.parts} marks={stable.current.marks} busy={false}
            decide={(tool, allow, all, always) => act.decide(id, tool.ask!.action, tool.ask!.key, allow, all, always)}
            reply={(tool, answer) => act.answer(id, tool.question!.action!, tool.question!.key!, answer)} />
          {item.state === "queued" && <p className="st">Waiting for its turn</p>}
          {item.state === "running" && <p className="st" role="status"><i className="spin" />{item.wait ?? "Working"}</p>}
          {item.state === "stopped" && <p className="st">{item.error ?? "Stopped"}</p>}
          {item.state === "held" && (
            <section className="askbox">
              <h3>This was cut off when Wanderful closed</h3>
              <p>It may have partly run, and it will not be repeated by itself. The agent is told this if you continue.</p>
              <div className="acts"><button className="chip pri" onClick={() => act.goOn(id, true)}>Continue</button><button className="chip" onClick={() => act.goOn(id, false)}>End here</button></div>
            </section>
          )}
          {item.state === "failed" && <div className="acts"><p className="err" role="alert">{item.error}</p>{!item.closed && !viewing && <button className="chip" onClick={() => act.again(id)}>Try again</button>}</div>}
          {item.tokens && <p className="tok">{item.tokens.fresh.toLocaleString()} new, {item.tokens.reused.toLocaleString()} reused, {item.tokens.output.toLocaleString()} written tokens</p>}
          {item.closed && item.sent && (
            <div className="acts brs">
              {tags}
              {onBranch && <button className="ib bh" onClick={() => onBranch(item.id)} aria-label="Branch from here" title="Branch from here"><Icon name="branch" /></button>}
            </div>
          )}
        </div>
      )}
    </article>
  );
});

/** An earlier question, to change where it stands. The conversation then goes on from there. */
function EditQuestion({ item, close, toBranch }: { item: Exchange; close: () => void; toBranch?: (words: string) => void }) {
  const act = useCommands();
  const items = useItems();
  const [text, setText] = useState(item.question);
  const [sending, setSending] = useState(false);
  // Sending it again after a lost reply finds the first one.
  const [questionId] = useState(() => crypto.randomUUID());
  const field = useRef<HTMLTextAreaElement>(null);
  const slash = useSlash(text, setText, field);
  useLayoutEffect(() => {
    const el = field.current!;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 260)}px`;
  }, [text]);
  useEffect(() => {
    field.current!.focus({ preventScroll: true });
    field.current!.setSelectionRange(text.length, text.length);
  }, []);
  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    const used = item.used?.map((one) => one.id).filter((one) => items.get(one)?.removed === false) ?? [];
    if (await act.rewind(item.id, text, questionId, used, chosenIn(item.used))) close();
    else setSending(false);
  };
  return (
    <form className="eq" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <textarea ref={field} name="edit" aria-label="Edit this question" value={text} onChange={(event) => setText(event.target.value)} {...slash.field}
        onKeyDown={(event) => {
          if (slash.keys(event)) return;
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); }
          if (event.key === "Escape") { event.stopPropagation(); close(); }
        }} />
      {slash.list}
      <p>Replaces this answer and what follows. Changes to files stay.</p>
      <div className="acts">
        <button className="chip pri" disabled={!text.trim() || sending}>Ask again</button>
        {toBranch && <button type="button" className="chip" disabled={sending} onClick={() => toBranch(text)}>In a new branch</button>}
        <button type="button" className="chip" disabled={sending} onClick={close}>Cancel</button>
      </div>
    </form>
  );
}

export const STATE: Record<Exchange["state"], string> = {
  queued: "Waiting", running: "Working", waiting: "Needs your answer", held: "Needs your answer", finished: "", failed: "Failed", stopped: "Stopped",
};

/** Stays at the newest words while the reader is at the bottom, and keeps still when they scrolled up. */
export function useFollow(changes: unknown, open = true) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [changes]);
  // The question field takes room from the words. They stay at their end then.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let before = el.clientHeight;
    const sizes = new ResizeObserver(() => {
      if (el.clientHeight < before && atEnd.current) el.scrollTop = el.scrollHeight;
      before = el.clientHeight;
    });
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [open]);
  const onScroll = () => {
    const el = box.current!;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < AT_END;
  };
  return { box, onScroll, atEnd };
}

/** Text that survives closing the page. */
export function useDraft(key: string) {
  const [text, setText] = useState(() => localStorage.getItem(`draft:${key}`) ?? "");
  // A passage can be added from elsewhere on the page.
  useEffect(() => {
    const added = (event: Event) => (event as CustomEvent<string>).detail === key && setText(localStorage.getItem(`draft:${key}`) ?? "");
    addEventListener("draft-added", added);
    return () => removeEventListener("draft-added", added);
  }, [key]);
  const set = (next: string) => {
    if (next) localStorage.setItem(`draft:${key}`, next);
    else localStorage.removeItem(`draft:${key}`);
    setText(next);
  };
  return [text, set] as const;
}
/** How much of its boxes the next question gives, where the user said so (`src/amount.ts`). Kept like its words, and the same in every view of the conversation. */
export function useNamed(key: string) {
  const [text, setText] = useDraft(`named:${key}`);
  const named = text.split(" ").filter(Boolean);
  const set = (next: string[]) => {
    setText(next.join(" "));
    dispatchEvent(new CustomEvent("draft-added", { detail: `named:${key}` }));
  };
  return { named, set, choose: (id: string, amount: Amount | undefined) => set(withAmount(named, id, amount)) };
}
/** Puts words after what is being written in a conversation, and the cursor behind them. */
export function addToDraft(key: string, words: string): void {
  const before = localStorage.getItem(`draft:${key}`)?.trimEnd();
  localStorage.setItem(`draft:${key}`, `${before ? `${before}\n\n` : ""}${words}\n\n`);
  dispatchEvent(new CustomEvent("draft-added", { detail: key }));
  setTimeout(() => {
    const field = [...document.querySelectorAll<HTMLTextAreaElement>(`[data-composer="${CSS.escape(key)}"] textarea`)].at(-1);
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.value.length, field.value.length);
    if (field) field.scrollTop = field.scrollHeight;
  }, 60);
}

/** The question row of a box. It comes when the box is chosen, on a phone only with a tap on the bubble, and goes with the choice. */
export function useAsking(active: boolean) {
  const [asked, setAsked] = useState(false);
  const viewing = useViewing();
  useEffect(() => {
    setAsked(active && !TOUCH && !viewing);
  }, [active, viewing]);
  // At once, inside the tap: a phone opens its keyboard only then.
  const toggle = (on = !asked) => flushSync(() => setAsked(on));
  return { asked, setAsked, toggle };
}
/** Only for fingers: with a mouse, choosing the box is enough. */
export const AskButton = ({ title, on, toggle }: { title: string; on: boolean; toggle: () => void }) => TOUCH && (
  <button className={`ib ask ${on ? "act" : ""}`} onClick={toggle} aria-expanded={on} aria-label={`Ask in ${title}`} title="Ask"><Icon name="chat" /></button>
);

/**
 * The question field of a box that was just chosen. Until the user writes or clicks in it, keys that make no letter are about the
 * box, and so is what is pasted with "box". Not right after the page opened, when nobody has chosen anything.
 */
export const freshen = (field: HTMLTextAreaElement, pastes: "box" | "words") => { if (navigator.userActivation?.hasBeenActive !== false) field.dataset.fresh = pastes; };

/** `asked`: the user tapped to write here, so it takes the focus on a phone too. */
export function Composer({ conversation, working, focus, asked, sent }: { conversation: ConversationInfo; working: boolean; focus?: boolean; asked?: boolean; sent?: () => void }) {
  const act = useCommands();
  const [text, setText] = useDraft(conversation.id);
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const chosen = useRef(false);
  const slash = useSlash(text, setText, box);
  /** The same words keep the same id until they are taken, so a retry after a lost reply is not a second question. */
  const pending = useRef<{ text: string; id: string }>(undefined);
  const canAsk = !!conversation.model;
  /** Everything connected. The app leaves out what the agent already has, also when a change is still being saved. */
  const items = useItems();
  const attached = [...items.values()].filter((item) => !item.removed && item.attached.includes(conversation.id)).map((item) => item.id);
  const { named, set: setNamed, choose } = useNamed(conversation.id);
  const due = useDue(conversation.id);
  useLayoutEffect(() => {
    if (!box.current) return;
    box.current.style.height = "auto";
    // An empty field is one row, also after the text size changes.
    if (text) box.current.style.height = `${Math.min(box.current.scrollHeight + 2, 180)}px`;
  }, [text]);
  useLayoutEffect(() => {
    // Words that were just marked stay so.
    if ((asked || (focus && !TOUCH)) && getSelection()?.isCollapsed !== false) box.current?.focus({ preventScroll: true });
    // Only when the box is chosen, not when its first question was just sent.
    if (asked && !chosen.current && !focus && !TOUCH && !text && document.activeElement === box.current) freshen(box.current!, "words");
    chosen.current = !!asked;
  }, [focus, asked]);
  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!text.trim() || sending || !canAsk) return;
    if (pending.current?.text !== text) pending.current = { text, id: crypto.randomUUID() };
    setSending(true);
    if (await act.ask(conversation.id, text, pending.current.id, attached, named.filter((one) => attached.includes(boxOf(one))))) {
      pending.current = undefined;
      // What stays connected keeps what was chosen for it.
      if (named.length) setNamed(named.filter((one) => attached.includes(boxOf(one)) && items.has(boxOf(one)) && lasts(items.get(boxOf(one))!)));
      // Something may have been typed meanwhile, here or in the other view of this conversation.
      if (localStorage.getItem(`draft:${conversation.id}`) === text) setText("");
      sent?.();
    }
    setSending(false);
  };
  const stop = working && <button type="button" className="go stop" onClick={() => act.stop(conversation.id)} aria-label="Stop" title="Stop"><Icon name="stop" /></button>;
  // In view mode, an agent at work can still be stopped.
  if (useViewing()) return stop && <div className="cp only">{stop}</div>;
  return (
    <>
    <Attached ids={due.map((one) => one.id)} named={named} choose={choose} changed={new Set(due.filter((one) => one.changed).map((one) => one.id))} had={new Set(due.filter((one) => one.had).map((one) => one.id))} fixed={new Set(due.filter((one) => !attached.includes(one.id)).map((one) => one.id))} detach={(id) => act.attach([id], conversation.id, false)} />
    <form className="cp" onSubmit={send} data-composer={conversation.id}>
      <PickFiles className="ib clip" label="Add files to the question" take={(files) => act.addFiles(files, conversation.id)} />
      <textarea ref={box} rows={1} value={text} name="question" aria-label={`Question in ${conversation.name || "the new conversation"}`} placeholder={canAsk ? (working ? "Ask next" : "Ask") : "Pick a model first"}
        onChange={(event) => { delete event.target.dataset.fresh; setText(event.target.value); }} {...slash.field}
        onPointerDown={(event) => delete event.currentTarget.dataset.fresh} onBlur={(event) => { delete event.target.dataset.fresh; slash.field.onBlur(); }}
        onKeyDown={(event) => { if (slash.keys(event)) return; if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
      {slash.list}
      {stop}
      <button className="go" aria-label="Send" title="Send" disabled={!text.trim() || sending || !canAsk}><Icon name="send" /></button>
    </form>
    </>
  );
}
