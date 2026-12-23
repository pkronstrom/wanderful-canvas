import { useState } from "react";
import type { MapState, Tab } from "../shared.ts";
import { statusOf } from "./model.ts";
import { Icon } from "./parts.tsx";

/** What the user should know about a canvas they are not looking at. The most pressing thing only. */
export function markOf(state: MapState, tab: string): "asking" | "failed" | "new" | "working" | undefined {
  const kinds = new Set(state.conversations.filter((one) => one.tab === tab && !one.removed).map((one) => statusOf(one, state.exchanges.filter((item) => item.conversationId === one.id)).kind));
  return (["asking", "failed", "new", "working"] as const).find((kind) => kinds.has(kind));
}
const SAYS = { asking: "needs your answer", failed: "something failed", new: "new answer", working: "an agent is working" };

/** The canvases of a project. A click on the open one renames it, and dragging changes the order. */
export function Tabs({ state, tabs, open, fixed, go, add, rename, remove, order }: {
  state: MapState; tabs: Tab[]; open: string; /** Only for going from one to another. */ fixed: boolean;
  go(id: string): void; add(): void; rename(id: string, name: string): void; remove(id: string): void; order(ids: string[]): void;
}) {
  const [naming, setNaming] = useState<string>();
  const [held, setHeld] = useState<string>();
  const drop = (on: string) => {
    if (!held || held === on) return;
    const ids = tabs.map((tab) => tab.id);
    const to = ids.indexOf(on);
    ids.splice(ids.indexOf(held), 1);
    ids.splice(to, 0, held);
    order(ids);
  };
  return (
    <nav className="tabs" aria-label="Canvases of this project">
      {tabs.map((tab) => {
        const mark = tab.id === open ? undefined : markOf(state, tab.id);
        if (naming === tab.id && tab.id === open && !fixed)
          return (
            <span className="tab on" key={tab.id}>
              <input name="tab" autoFocus defaultValue={tab.name} aria-label="Name of this canvas" maxLength={60} onFocus={(event) => event.target.select()}
                onBlur={(event) => { setNaming(undefined); const name = event.target.value.trim(); if (name && name !== tab.name) rename(tab.id, name); }}
                onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { event.currentTarget.value = tab.name; event.currentTarget.blur(); } }} />
            </span>
          );
        return (
          <span className={`tab ${tab.id === open ? "on" : ""}`} key={tab.id} draggable={!fixed} onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("application/x-wanderful-tab", tab.id); setHeld(tab.id); }}
            onDragEnd={() => setHeld(undefined)} onDragOver={(event) => { if (held) event.preventDefault(); }} onDrop={(event) => { if (!held) return; event.preventDefault(); drop(tab.id); setHeld(undefined); }}>
            <button aria-current={tab.id === open || undefined} title={tab.id === open && !fixed ? "Click to rename" : mark ? `${tab.name}: ${SAYS[mark]}` : tab.name} onClick={() => (tab.id !== open ? go(tab.id) : !fixed && setNaming(tab.id))}>
              {mark && <i className={`mk ${mark}`} role="img" aria-label={SAYS[mark]} />}{tab.name}
            </button>
            {tab.id === open && tabs.length > 1 && !fixed && <button className="x" onClick={() => remove(tab.id)} aria-label={`Remove the canvas ${tab.name}`} title="Remove this canvas"><Icon name="close" /></button>}
          </span>
        );
      })}
      {!fixed && <button className="add" onClick={add} aria-label="New canvas in this project" title="New canvas in this project"><Icon name="plus" /></button>}
    </nav>
  );
}
