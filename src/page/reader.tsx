import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ConversationInfo, Exchange, MapState } from "../shared.ts";
import { useCommands, useViewing } from "./commands.ts";
import { Composer, ExchangeView, useFollow } from "./exchange.tsx";
import { nameOf, statusOf } from "./model.ts";
import { Notes } from "./node.tsx";
import { Icon } from "./parts.tsx";

/** One conversation over the whole page, with what it inherited folded above it. */
export function Reader({ state, id, exchange, close }: { state: MapState; id: string; exchange?: string; close: () => void }) {
  const act = useCommands();
  const conversation = state.conversations.find((item) => item.id === id)!;
  // From the first conversation down to this one, each up to where the next branched off.
  const path: { conversation: ConversationInfo; exchanges: Exchange[] }[] = [];
  for (let at: ConversationInfo | undefined = conversation, until = Infinity; at; ) {
    const here: ConversationInfo = at;
    path.unshift({ conversation: here, exchanges: state.exchanges.filter((item) => item.conversationId === here.id && item.number <= until).sort((a, b) => a.number - b.number) });
    const start: Exchange | undefined = here.from && state.exchanges.find((item) => item.id === here.from!.exchange);
    until = start?.number ?? 0;
    at = start && state.conversations.find((item) => item.id === start.conversationId);
  }
  const own = path.at(-1)!.exchanges;
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const isOpen = (item: Exchange) => folds[item.id] ?? (item.conversationId === id || item.id === exchange);
  const all = path.flatMap((step) => step.exchanges);
  const anyShut = all.some((item) => !isOpen(item));
  const { box, onScroll, atEnd } = useFollow(own);
  useLayoutEffect(() => {
    if (!exchange) return;
    atEnd.current = false;
    box.current?.querySelector(`[data-ex="${CSS.escape(exchange)}"]`)?.scrollIntoView({ block: "start" });
  }, [exchange]);
  const viewing = useViewing();
  const latest = useRef(close);
  latest.current = close;
  /** A branch starts on the canvas, so that is where it goes. */
  const onBranch = useCallback((exchange: string, edit?: string) => {
    latest.current();
    setTimeout(() => document.dispatchEvent(new CustomEvent("wanderful:branch", { detail: { exchange, edit } })));
  }, []);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!root.current?.contains(before)) root.current?.focus();
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  const status = statusOf(conversation, own);
  return (
    <section className="reader" ref={root} tabIndex={-1} aria-label={nameOf(conversation)}>
      <header className="rh">
        <nav aria-label="Path">
          {path.map(({ conversation: step }, index) => (
            <span key={step.id}>{index > 0 && <Icon name="chev" />}<button aria-current={step.id === id || undefined} onClick={() => act.openReader(step.id)}>{nameOf(step)}</button></span>
          ))}
        </nav>
        {all.length > 1 && <button className="chip" onClick={() => setFolds(Object.fromEntries(all.map((item) => [item.id, anyShut])))}>{anyShut ? "Expand all" : "Collapse all"}</button>}
        <button className="ib" onClick={close} aria-label="Back to the map" title="Back to the map"><Icon name="close" /></button>
      </header>
      <div className="rs" ref={box} onScroll={onScroll}>
        <div className="col">
          {path.map(({ conversation: step, exchanges }, index) => (
            <section key={step.id}>
              {index < path.length - 1 && <p className="earl">Earlier, in {nameOf(step)}</p>}
              {index > 0 && step.from?.quote && <p className="from">About “{step.from.quote.slice(0, 300)}”</p>}
              {exchanges.map((item) => (
                <ExchangeView key={item.id} own={step.id === id} item={item} open={isOpen(item)} toggle={() => setFolds({ ...folds, [item.id]: !isOpen(item) })} onBranch={viewing ? undefined : onBranch}
                  branches={state.conversations.filter((branch) => !branch.removed && state.tabs.some((tab) => tab.id === branch.tab && !tab.removed) && branch.from?.exchange === item.id)} />
              ))}
            </section>
          ))}
          {own.length === 0 && <p className="empty">Ask something about this project.</p>}
        </div>
      </div>
      <Notes conversation={conversation} />
      <Composer key={id} conversation={conversation} working={status.kind === "working" || status.kind === "asking"} focus />
    </section>
  );
}
