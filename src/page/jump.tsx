import { useMemo, useRef, useState } from "react";
import type { MapState } from "../shared.ts";
import { type Found, findBoxes } from "./find.ts";
import { Icon } from "./parts.tsx";

const ICON: Record<Found["kind"], Parameters<typeof Icon>[0]["name"]> = { chat: "chat", note: "note", link: "link", image: "image", file: "file", ref: "ref" };

/** Type a few words, and Enter goes to the box. Finds conversations, notes and files on every canvas of the project. */
export function Jump({ state, tab, go, close }: { state: MapState; tab: string; go: (id: string) => void; close: () => void }) {
  const [words, setWords] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const found = useMemo(() => findBoxes(state, words, tab), [state, words, tab]);
  const on = Math.min(at, found.length - 1);
  const move = (by: number) => {
    const next = Math.max(0, Math.min(found.length - 1, on + by));
    setAt(next);
    list.current?.children[next]?.scrollIntoView({ block: "nearest" });
  };
  const keys = (event: React.KeyboardEvent) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") close();
    else if (event.key === "ArrowDown") move(1);
    else if (event.key === "ArrowUp") move(-1);
    else if (event.key === "Enter" && found[on]) go(found[on].id);
    else return;
    event.preventDefault();
  };
  return (
    <div className="cover" onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="sheet jump" role="dialog" aria-label="Go to a box" onKeyDown={keys}>
        <input name="jump" autoFocus autoComplete="off" value={words} placeholder="Go to a conversation, note or file" aria-label="Go to a box" role="combobox" aria-expanded aria-controls="jumps" aria-activedescendant={found[on] && `jump-${found[on].id}`}
          onChange={(event) => { setWords(event.target.value); setAt(0); }} />
        <div className="pick" id="jumps" role="listbox" aria-label="Boxes" ref={list}>
          {found.map((one, index) => (
            <button key={one.id} id={`jump-${one.id}`} role="option" tabIndex={-1} aria-selected={index === on} onPointerMove={() => setAt(index)} onClick={() => go(one.id)}>
              <Icon name={ICON[one.kind]} /><span>{one.title}{one.near && <small>{one.near}</small>}</span>{one.tab !== tab && <em>{state.tabs.find((it) => it.id === one.tab)?.name}</em>}
            </button>
          ))}
          {!found.length && <p className="empty">Nothing with these words.</p>}
        </div>
      </div>
    </div>
  );
}
