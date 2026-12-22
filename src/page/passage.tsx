import { useEffect, useRef, useState } from "react";
import { useCommands } from "./commands.ts";
import { Icon } from "./parts.tsx";

type Pick = { exchange: string; quote: string; left: number; top: number; id: string };

/** Highlight a passage in a finished answer, and ask about it in a new branch. */
export function PassageAsk() {
  const act = useCommands();
  const [pick, setPick] = useState<Pick>();
  const [busy, setBusy] = useState(false);
  const pop = useRef<HTMLFormElement>(null);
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
        CSS.highlights?.set("pick", new Highlight(range.cloneRange()));
        const box = range.getBoundingClientRect();
        setPick({
          id: crypto.randomUUID(), exchange: answer.dataset.answer!, quote,
          left: Math.max(8, Math.min(innerWidth - 338, box.left + box.width / 2 - 165)),
          top: box.bottom + 60 < innerHeight ? box.bottom + 8 : Math.max(44, box.top - 54),
        });
      });
    };
    const leave = (event: PointerEvent) => {
      if (!pop.current?.contains(event.target as Node)) setPick(undefined);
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
  useEffect(() => {
    if (!pick) CSS.highlights?.delete("pick");
  }, [pick]);
  if (!pick) return null;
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
      <input name="question" autoFocus aria-label="Question about the passage, in a new branch" placeholder="Ask about this in a new branch" autoComplete="off" />
      <button disabled={busy}><Icon name="branch" />Branch</button>
    </form>
  );
}
