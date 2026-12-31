import { useEffect, useRef, useState } from "react";
import { useCommands } from "./commands.ts";
import { addToDraft } from "./exchange.tsx";
import { quoted, sourced } from "./quote.ts";
import { useItems } from "./item.tsx";
import { TOUCH } from "./look.ts";
import { HIGHLIGHTS } from "./pdf-notes.tsx";
import { Icon } from "./parts.tsx";
import { QuickBox } from "./quick-box.tsx";
import type { AskAbout } from "./table.tsx";

/** A row or paragraph the pointer is on, with the place for its button. */
type Row = { block: Element; left: number; top: number };

const BLOCKS = "li, p, h1, h2, h3, h4, h5, h6, blockquote, pre, tr";

/** The row, paragraph or code block of a finished answer that `target` is in. Not in what the agent thought or ran. */
function blockAt(target: Element): Element | undefined {
  const answer = target.closest(".ans");
  if (!answer || answer.closest(".tool") || !answer.closest("[data-answer]")) return undefined;
  const near = target.closest(BLOCKS);
  const block = near?.closest("li, blockquote, tr") ?? near;
  return block && answer.contains(block) && block.textContent!.trim().length > 2 ? block : undefined;
}

/** What a block says itself, without the list inside it. */
function rangeOf(block: Element): Range {
  const range = document.createRange();
  range.selectNodeContents(block);
  const inner = block.matches("li") && [...block.children].find((child) => child.matches("ul, ol"));
  if (inner) range.setEndBefore(inner);
  return range;
}

/** Where the button of a block goes: after its last word. Nowhere when that is out of view or too small to read. */
function rowOf(block: Element): Row | undefined {
  const last = [...rangeOf(block).getClientRects()].filter((rect) => rect.width > 0).at(-1);
  const frame = block.closest(".sc, .rs")?.getBoundingClientRect();
  if (!last || !frame) return undefined;
  const middle = last.top + last.height / 2;
  if (middle < frame.top || middle > frame.bottom || last.height < 9) return undefined;
  const size = TOUCH ? 36 : 20;
  return { block, left: Math.min(last.right + 3, frame.right - size), top: middle - size / 2 };
}

/** Which pages of a PDF a passage is on. */
function pagesOf(range: Range): string | undefined {
  const [first, last] = [range.startContainer, range.endContainer].map((one) => (one instanceof Element ? one : one.parentElement)?.closest<HTMLElement>("[data-page]")?.dataset.page);
  return first && (last && last !== first ? `pages ${first} to ${last}` : `page ${first}`);
}

/** Marks these words in the PDF that is open. `text`: what is written on them. `words`: to write something on them now. */
export type MarkPassage = { range: Range; colour: string; text?: string; words: boolean; /** The conversation where they were asked about. */ asked?: string };
/** Where a new conversation about a box goes. */
export function besideBox(id: string | undefined): { x: number; y: number } | undefined {
  const node = id && document.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`);
  return node ? { x: parseFloat(node.style.left) + node.offsetWidth + 110, y: parseFloat(node.style.top) } : undefined;
}

/** Room for the window with all conversations. */
const TALL = 300;

/** Where a passage is from: an answer, or a note, file or link. */
type Source = { exchange?: string; item?: string; /** Rows of a table: they go without the rest of the file. */ rows?: true; /** Of a PDF, such as "page 3". */ page?: string };
/** `writing`: it was selected in a note that is being changed, so the cursor stays there. */
type Pick = Source & { range?: Range; quote: string; place: { x: number; top?: number; bottom?: number }; id: string; writing?: boolean };

/**
 * Highlight a passage, and ask about it in a new conversation, or add it to what is being written in one that is there.
 * `conversationOf` an answer. `current`: the conversation that was used last.
 */
export function PassageAsk({ conversations, current, conversationOf }: { conversations: { id: string; name: string }[]; current?: string; conversationOf: (exchange: string) => string | undefined }) {
  const items = useItems();
  const act = useCommands();
  const [pick, setPick] = useState<Pick>();
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  /** The conversations to add it to are shown. */
  const [adding, setAdding] = useState(false);
  const [row, setRow] = useState<Row>();
  const pop = useRef<HTMLFormElement>(null);
  const open = (range: Range | undefined, quote: string, source: Source, box = range!.getBoundingClientRect()) => {
    if (range) CSS.highlights?.set("pick", new Highlight(range.cloneRange()));
    setRow(undefined);
    setPick({
      id: crypto.randomUUID(), ...source, range: source.page ? range!.cloneRange() : undefined, quote, writing: !range,
      place: {
        x: box.left + box.width / 2 - 140,
        // Below the words, or above them and then growing upwards.
        ...(box.bottom + TALL < innerHeight ? { top: box.bottom + 8 } : box.top > TALL ? { bottom: innerHeight - box.top + 8 } : { top: Math.max(44, innerHeight - TALL) }),
      },
    });
    setText("");
    setAdding(false);
  };
  useEffect(() => {
    const asked = (event: Event) => {
      const { item, quote, box, rows } = (event as CustomEvent<AskAbout>).detail;
      open(undefined, quote, { item, rows }, box);
      setPick((now) => now && { ...now, writing: false });
    };
    addEventListener("ask-about", asked);
    return () => removeEventListener("ask-about", asked);
  }, []);
  useEffect(() => {
    const look = (event: Event) => {
      if (pop.current?.contains(event.target as Node)) return;
      if (event instanceof KeyboardEvent && !(event.shiftKey && event.key.startsWith("Arrow"))) return;
      const field = (event.target as Element).closest?.<HTMLTextAreaElement>("textarea[data-passage]");
      if (field && event instanceof PointerEvent)
        return void setTimeout(() => {
          const quote = field.value.slice(field.selectionStart, field.selectionEnd).trim();
          if (quote.length >= 3) open(undefined, quote, { item: field.dataset.passage }, new DOMRect(event.clientX, event.clientY - 10, 0, 20));
        });
      if ((event.target as Element).closest?.("input, textarea")) return;
      setTimeout(() => {
        const selection = getSelection();
        if (!selection?.rangeCount || selection.isCollapsed) return;
        const range = selection.getRangeAt(0);
        const quote = selection.toString().trim();
        const start = range.commonAncestorContainer;
        const answer = (start instanceof Element ? start : start.parentElement)?.closest(".ans, .ft, .lcard, .pds")?.closest<HTMLElement>("[data-answer], [data-passage]");
        if (!answer || quote.length < 3) return;
        open(range, quote, answer.dataset.answer ? { exchange: answer.dataset.answer } : { item: answer.dataset.passage, page: pagesOf(range) });
      });
    };
    const leave = (event: PointerEvent) => {
      if (!(event.target as Element).closest?.(".rowb")) setRow(undefined);
    };
    // Typing goes on in the note, so this is out of the way.
    const type = (event: KeyboardEvent) => void (!pop.current?.contains(event.target as Node) && !event.shiftKey && setPick(undefined));
    document.addEventListener("keydown", type);
    document.addEventListener("pointerup", look);
    document.addEventListener("keyup", look);
    document.addEventListener("pointerdown", leave, true);
    return () => {
      document.removeEventListener("keydown", type);
      document.removeEventListener("pointerup", look);
      document.removeEventListener("keyup", look);
      document.removeEventListener("pointerdown", leave, true);
    };
  }, []);
  // Fingers: a long press selects text without the events a mouse gives, so wait until the selection rests.
  // A tap on a row shows its button.
  useEffect(() => {
    if (!TOUCH) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const rest = () => {
      clearTimeout(timer);
      if (!pop.current?.contains(document.activeElement)) timer = setTimeout(() => document.dispatchEvent(new Event("pointerup")), 500);
    };
    const tap = (event: MouseEvent) => {
      const target = event.target as Element;
      if (target.closest(".rowb, .pop, a, mark, button") || pop.current) return;
      const block = blockAt(target);
      setRow(block && getSelection()?.isCollapsed ? rowOf(block) : undefined);
    };
    document.addEventListener("selectionchange", rest);
    document.addEventListener("click", tap);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", rest);
      document.removeEventListener("click", tap);
    };
  }, []);
  // The small button after the row the pointer is on.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      clearTimeout(timer);
      setRow(undefined);
    };
    const over = (event: PointerEvent) => {
      const target = event.target as Element;
      if (event.pointerType === "touch" || event.buttons || pop.current) return;
      if (target.closest(".rowb")) return clearTimeout(timer);
      const block = blockAt(target);
      clearTimeout(timer);
      if (!block || !getSelection()?.isCollapsed) {
        timer = setTimeout(() => setRow(undefined), 250);
        return;
      }
      setRow((old) => (old?.block === block ? old : rowOf(block)));
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("wheel", hide, { capture: true, passive: true });
    document.addEventListener("keydown", hide);
    return () => {
      hide();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("wheel", hide, true);
      document.removeEventListener("keydown", hide);
    };
  }, []);
  useEffect(() => {
    if (!pick) CSS.highlights?.delete("pick");
  }, [pick]);
  if (!pick) {
    if (!row) return null;
    const ask = () => {
      const exchange = row.block.closest<HTMLElement>("[data-answer]")?.dataset.answer;
      if (!exchange) return setRow(undefined);
      const range = rangeOf(row.block);
      const quote = row.block.matches("tr") ? [...row.block.children].map((cell) => cell.textContent!.trim()).join(" ") : range.toString().trim();
      open(range, quote, { exchange });
    };
    return <button className="rowb" style={{ left: row.left, top: row.top }} onClick={ask} aria-label="Ask about this in a new branch" title="Ask about this in a new branch"><Icon name="branch" /></button>;
  }
  const own = pick.exchange && conversationOf(pick.exchange);
  const connected = pick.item ? items.get(pick.item)?.attached ?? [] : [];
  // Where it most likely belongs comes first.
  const likely = [own, ...connected, current];
  const rank = (id: string) => (likely.includes(id) ? likely.indexOf(id) : likely.length);
  const targets = [...conversations].sort((a, b) => rank(a.id) - rank(b.id));
  const file = pick.item && items.get(pick.item)?.title;
  const title = file && (pick.page ? `${file}, ${pick.page}` : file);
  const add = (to: string) => {
    addToDraft(to, `${quoted(pick.quote)}${title ? `\n${sourced(title)}` : ""}${text.trim() && `\n\n${text.trim()}`}`);
    act.select(to);
    setPick(undefined);
  };
  const mark = (colour: string, words = false, asked?: string) => {
    dispatchEvent(new CustomEvent<MarkPassage>("mark-passage", { detail: { range: pick.range!, colour, text: text.trim() || undefined, words, asked } }));
    getSelection()?.removeAllRanges();
    setPick(undefined);
  };
  const ask = async () => {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    const done = await act.branch(
      pick.item ? { id: pick.id, question: `${quoted(pick.quote)}${pick.page && title ? `\n${sourced(title)}` : ""}\n\n${question}`, questionId: `${pick.id}-1`, items: [pick.item], named: pick.rows && [pick.item] } : { id: pick.id, from: pick.exchange, quote: pick.quote, question, questionId: `${pick.id}-1` },
      besideBox(pick.item),
      !!pick.page,
    );
    setBusy(false);
    if (!done) return;
    // The words stay marked in the PDF, so that the way to the answer can be seen there.
    if (pick.range) mark(HIGHLIGHTS[0]![0], false, pick.id);
    setPick(undefined);
  };
  return (
    <QuickBox key={pick.id} box={pop} {...pick.place} label="Selected words" hint={pick.range ? "Ask or comment" : "Ask about this"} about={pick.range ? "Question or comment about the words" : "Question about the words"}
      text={text} write={setText} near={[pick.quote]} readOnly={busy} focus={!TOUCH && !pick.writing} most={pick.range && 4000} enter={() => void ask()} leave={() => setPick(undefined)} actions={<>
        <button className="main" disabled={busy || !text.trim()} title={pick.item ? "Ask an agent about this, in a new conversation (Enter)" : "Ask about this in a new branch (Enter)"}><Icon name={pick.item ? "chat" : "branch"} />{pick.item ? "Ask" : "Branch"}</button>
        {pick.range && <button type="button" onClick={() => mark(HIGHLIGHTS[0]![0], true)} title="Highlight this with a comment"><Icon name="text" />Comment</button>}
        <span className="gap" />
        {targets.length > 0 && <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} title="Add this to a conversation that is there">Add to…</button>}
      </>} after={adding && (
        <div className="to" role="group" aria-label="Add this to a conversation">
          {targets.map((one) => (
            <button key={one.id} type="button" title={one.name} onClick={() => add(one.id)}><Icon name="chat" /><span>{one.id === own ? "This conversation" : one.name || "New conversation"}</span></button>
          ))}
        </div>
      )}>
      {pick.range && <div className="hl" role="group" aria-label="Highlight">{HIGHLIGHTS.map(([colour, name]) => <button key={colour} type="button" onClick={() => mark(colour)} aria-label={`Highlight in ${name}`} title={`Highlight in ${name}`}><i style={{ background: colour }} /></button>)}</div>}
    </QuickBox>
  );
}
