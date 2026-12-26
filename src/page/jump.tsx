import { useMemo, useRef, useState } from "react";
import type { MapState } from "../shared.ts";
import { type Command, type Found, findBoxes, findCommands } from "./find.ts";
import { Icon } from "./parts.tsx";

const ICON: Record<Found["kind"], Parameters<typeof Icon>[0]["name"]> = { chat: "chat", note: "note", link: "link", image: "image", file: "file", ref: "ref" };

/** So many of the newest boxes stand above the commands, before anything was typed. */
const NEWEST = 6;
type Row = { key: string; icon?: Command["icon"]; title: string; near?: string; about?: string; run: () => void };

/** Type a few words, and Enter goes to the box or runs the command. Finds conversations, notes and files on every canvas of the project, and what the menus offer. */
export function Jump({ state, tab, commands, go, close }: { state: MapState; tab: string; commands: () => Command[]; go: (id: string, answer?: string) => void; close: () => void }) {
  const [words, setWords] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const [all] = useState(commands);
  const found = useMemo((): Row[] => {
    const boxes = findBoxes(state, words, tab, words.trim() ? undefined : NEWEST).map((one) => ({ near: one.near, row: { key: one.id, icon: ICON[one.kind], title: one.title, near: one.near, about: one.tab === tab ? undefined : state.tabs.find((it) => it.id === one.tab)?.name, run: () => go(one.id, one.answer) } }));
    const rows = findCommands(all, words).map((one, i): Row => ({ key: `command-${i}`, icon: one.icon, title: one.label, about: one.about, run: () => { close(); one.run(); } }));
    // A box with the words in its name comes first, one that only has them in its text last.
    return [...boxes.filter((one) => !one.near).map((one) => one.row), ...rows, ...boxes.filter((one) => one.near).map((one) => one.row)];
  }, [state, words, tab, all]);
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
    else if (event.key === "Enter" && found[on]) found[on].run();
    else return;
    event.preventDefault();
  };
  return (
    <div className="cover" onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="sheet jump" role="dialog" aria-label="Find a box or command" onKeyDown={keys}>
        <input name="jump" autoFocus autoComplete="off" value={words} placeholder="Find a box or a command" aria-label="Find a box or command" role="combobox" aria-expanded aria-controls="jumps" aria-activedescendant={found[on] && `jump-${found[on].key}`}
          onChange={(event) => { setWords(event.target.value); setAt(0); }} />
        <div className="pick" id="jumps" role="listbox" aria-label="Boxes and commands" ref={list}>
          {found.map((one, index) => (
            <button key={one.key} id={`jump-${one.key}`} role="option" tabIndex={-1} aria-selected={index === on} onPointerMove={() => setAt(index)} onClick={one.run}>
              {one.icon ? <Icon name={one.icon} /> : <i className="i" />}<span>{one.title}{one.near && <small>{one.near}</small>}</span>{one.about && <em>{one.about}</em>}
            </button>
          ))}
          {!found.length && <p className="empty">Nothing with these words.</p>}
        </div>
      </div>
    </div>
  );
}
