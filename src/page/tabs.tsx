import { useRef, useState } from "react";
import type { MapState, Tab } from "../shared.ts";
import { statusOf } from "./model.ts";
import { Icon } from "./parts.tsx";
import { useCommands } from "./commands.ts";
import { referenceTo } from "./copy.ts";
import { Menu, type MenuAt } from "./menu.tsx";

/** What the user should know about a canvas they are not looking at. The most pressing thing only. */
export function markOf(state: MapState, tab: string): "asking" | "failed" | "new" | "working" | undefined {
  const kinds = new Set(state.conversations.filter((one) => one.tab === tab && !one.removed).map((one) => statusOf(one, state.exchanges.filter((item) => item.conversationId === one.id)).kind));
  return (["asking", "failed", "new", "working"] as const).find((kind) => kinds.has(kind));
}
/** A name for a new canvas that none has yet, also none that was removed. */
export function newName(tabs: readonly Tab[]): string {
  const names = new Set(tabs.map((one) => one.name));
  let number = tabs.filter((one) => !one.removed).length + 1;
  while (names.has(`Canvas ${number}`)) number++;
  return `Canvas ${number}`;
}
/** Milliseconds between the clicks of a double click. */
const TWICE = 450;
const SAYS = { asking: "needs your answer", failed: "something failed", new: "new answer", working: "an agent is working" };

/** The canvases of a project. A double click on the open one renames it, and dragging changes the order. */
export function Tabs({ state, tabs, open, fixed, go, add, rename, remove, order }: {
  state: MapState; tabs: Tab[]; open: string; /** Only for going from one to another. */ fixed: boolean;
  go(id: string): void; add(): void; rename(id: string, name: string): void; remove(id: string): void; order(ids: string[]): void;
}) {
  const [naming, setNaming] = useState<string>();
  const act = useCommands();
  /** The click before. Safari on a tablet does not count them. */
  const clicked = useRef({ tab: "", at: 0 });
  /** A key does it at once: there is no second click with it. */
  const click = (tab: string, event: React.MouseEvent) => {
    const again = clicked.current.tab === tab && event.timeStamp - clicked.current.at < TWICE;
    clicked.current = { tab, at: event.timeStamp };
    if (tab !== open) go(tab);
    else if (!fixed && (again || !event.detail)) setNaming(tab);
  };
  const [menu, setMenu] = useState<MenuAt>();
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
          <span className={`tab ${tab.id === open ? "on" : ""}`} key={tab.id} data-tab={tab.id} draggable={!fixed} onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("application/x-wanderful-tab", tab.id); setHeld(tab.id); }}
            onDragEnd={() => setHeld(undefined)} onDragOver={(event) => { if (held) event.preventDefault(); }} onDrop={(event) => { if (!held) return; event.preventDefault(); drop(tab.id); setHeld(undefined); }}>
            <button onContextMenu={(event) => {
              event.preventDefault();
              const what = referenceTo(state.project.id, { canvas: tab.id }, tab.name, "Copy canvas as reference");
              setMenu({ x: event.clientX, y: event.clientY, title: tab.name, groups: [[...(fixed ? [] : [{ label: "Rename", icon: "edit" as const, run: () => { if (tab.id !== open) go(tab.id); setNaming(tab.id); } }]), { label: what.label, icon: "copy", run: () => act.copy(what) }]] });
            }} aria-current={tab.id === open || undefined} title={tab.id === open && !fixed ? "Double-click to rename" : mark ? `${tab.name}: ${SAYS[mark]}` : tab.name} onClick={(event) => click(tab.id, event)}>
              {mark && <i className={`mk ${mark}`} role="img" aria-label={SAYS[mark]} />}{tab.name}
            </button>
            {tab.id === open && tabs.length > 1 && !fixed && <button className="x" onClick={() => remove(tab.id)} aria-label={`Remove the canvas ${tab.name}`} title="Remove this canvas"><Icon name="close" /></button>}
          </span>
        );
      })}
      <button className="add" onClick={add} aria-label="New canvas in this project" title="New canvas in this project"><Icon name="plus" /></button>
      {menu && <Menu menu={menu} close={() => setMenu(undefined)} />}
    </nav>
  );
}
