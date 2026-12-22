import { useEffect, useRef, useState } from "react";
import { useCommands } from "./commands.ts";
import { TOUCH } from "./look.ts";
import { Icon } from "./parts.tsx";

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

type Pick = { exchange: string; quote: string; left: number; top: number; id: string };

/** Highlight a passage in a finished answer, and ask about it in a new branch. */
export function PassageAsk() {
  const act = useCommands();
  const [pick, setPick] = useState<Pick>();
  const [busy, setBusy] = useState(false);
  const [row, setRow] = useState<Row>();
  const pop = useRef<HTMLFormElement>(null);
  const open = (range: Range, quote: string, exchange: string) => {
    CSS.highlights?.set("pick", new Highlight(range.cloneRange()));
    const box = range.getBoundingClientRect();
    setRow(undefined);
    setPick({
      id: crypto.randomUUID(), exchange, quote,
      left: Math.max(8, Math.min(innerWidth - 338, box.left + box.width / 2 - 165)),
      top: box.bottom + 60 < innerHeight ? box.bottom + 8 : Math.max(44, box.top - 54),
    });
  };
  useEffect(() => {
    const look = (event: Event) => {
      if (pop.current?.contains(event.target as Node)) return;
      if (event instanceof KeyboardEvent && !(event.shiftKey && event.key.startsWith("Arrow"))) return;
      if ((event.target as Element).closest?.("input, textarea")) return;
      setTimeout(() => {
        const selection = getSelection();
        if (!selection?.rangeCount || selection.isCollapsed) return;
        const range = selection.getRangeAt(0);
        const quote = selection.toString().trim();
        const start = range.commonAncestorContainer;
        const answer = (start instanceof Element ? start : start.parentElement)?.closest(".ans")?.closest<HTMLElement>("[data-answer]");
        if (!answer || quote.length < 3) return;
        open(range, quote, answer.dataset.answer!);
      });
    };
    const leave = (event: PointerEvent) => {
      if (pop.current?.contains(event.target as Node)) return;
      setPick(undefined);
      if (!(event.target as Element).closest?.(".rowb")) setRow(undefined);
    };
    document.addEventListener("pointerup", look);
    document.addEventListener("keyup", look);
    document.addEventListener("pointerdown", leave, true);
    return () => {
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
      open(range, quote, exchange);
    };
    return <button className="rowb" style={{ left: row.left, top: row.top }} onClick={ask} aria-label="Ask about this in a new branch" title="Ask about this in a new branch"><Icon name="branch" /></button>;
  }
  return (
    <form className="pop" ref={pop} style={{ left: pick.left, top: pick.top }} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setPick(undefined); } }}
      onSubmit={async (event) => {
        event.preventDefault();
        const question = String(new FormData(event.currentTarget).get("question")).trim();
        if (!question || busy) return;
        setBusy(true);
        const done = await act.branch({ id: pick.id, from: pick.exchange, quote: pick.quote, question, questionId: `${pick.id}-1` });
        setBusy(false);
        if (done) setPick(undefined);
      }}>
      <input name="question" autoFocus={!TOUCH} aria-label="Question about the passage, in a new branch" placeholder="Ask about this in a new branch" autoComplete="off" />
      <button disabled={busy}><Icon name="branch" />Branch</button>
    </form>
  );
}
