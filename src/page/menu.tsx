import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { NodeLayout, Tint } from "../shared.ts";
import { useCommands, useViewing } from "./commands.ts";
import { TOUCH } from "./look.ts";
import { Icon } from "./parts.tsx";

export type Choice = { label: string; icon?: Parameters<typeof Icon>[0]["name"]; /** A colour in the place of the sign. */ tint?: Tint; /** It is what is chosen now. */ on?: boolean; run: () => void; /** It changes nothing, so view mode has it too. */ reads?: true; /** What `run` opens in the place of the menu. */ rows?: Choice[] };
/** What belongs together stands together, with a line between the groups. */
export type MenuAt = { x: number; y: number; title: string; groups: Choice[][] };

/** The menu of a right click or a long press. Everything in it can also be done another way. */
export function Menu({ menu, close }: { menu: MenuAt; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: menu.x, top: menu.y });
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = box.current!;
    box.current!.scrollTop = 0; // other rows can come in the place of the first ones
    setPlace({ left: Math.max(8, Math.min(innerWidth - w - 8, menu.x)), top: Math.max(8, Math.min(innerHeight - h - 8, menu.y)) });
    const before = document.activeElement as HTMLElement | null;
    box.current!.querySelector("button")?.focus({ preventScroll: true });
    return () => { if (document.activeElement === document.body) before?.focus?.({ preventScroll: true }); };
  }, [menu]);
  useEffect(() => {
    // One that is longer than the window is scrolled itself.
    const leave = (event: Event) => { if (!box.current?.contains(event.target as Node)) close(); };
    document.addEventListener("pointerdown", leave, true);
    document.addEventListener("wheel", leave, { passive: true });
    addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", leave, true);
      document.removeEventListener("wheel", leave);
      removeEventListener("blur", close);
    };
  }, [close]);
  const keys = (event: React.KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") return event.preventDefault(), close();
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...box.current!.querySelectorAll("button")];
    all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length]!.focus();
  };
  return (
    <div className="cm" role="menu" aria-label={menu.title} ref={box} style={place} onKeyDown={keys} onPointerDown={(event) => event.stopPropagation()} onContextMenu={(event) => event.preventDefault()}>
      {menu.groups.map((group) => (
        <div role="group" key={group[0]!.label}>
          {group.map(({ label, icon, tint, on, run }) => <button key={label} role={on === undefined ? "menuitem" : "menuitemradio"} aria-checked={on} onClick={() => { close(); run(); }}>{icon ? <Icon name={icon} /> : <i className={tint && "tint"} data-tint={tint} />}<span>{label}</span>{on && <Icon name="check" />}</button>)}
        </div>
      ))}
    </div>
  );
}

/** Opens the menu that a right click on the same place opens. */
export const MoreButton = ({ title }: { title: string }) => (
  <button className="ib pen more" aria-haspopup="menu" aria-label={`More for ${title}`} title="More" onClick={(event) => {
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    event.currentTarget.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: left, clientY: bottom + 4 }));
  }}><Icon name="more" /></button>
);

/** A locked box has this in the place of the bin. */
export function LockMark({ title, layout }: { title: string; layout: NodeLayout }) {
  const act = useCommands();
  if (useViewing()) return <span className="ib lok" role="img" title="Locked in its place" aria-label="Locked"><Icon name="lock" /></span>;
  return <button className="ib lok" title="Locked in its place. Click to unlock" aria-label={`Unlock ${title}`} onClick={() => act.arrange([{ ...layout, locked: false }])}><Icon name="lock" /></button>;
}

/** Off the map with one click. It can be undone and is in the bin. On a phone the row is too short, so there it is only in the menu. */
export const RemoveButton = ({ title, remove }: { title: string; remove: () => void }) => !TOUCH && (
  <button className="ib pen rm" aria-label={`Remove ${title}`} title="Remove" onClick={remove}><Icon name="trash" /></button>
);
