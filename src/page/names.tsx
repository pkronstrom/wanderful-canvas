import { type KeyboardEvent, type RefObject, type SyntheticEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { nameTo } from "../note-links.ts";
import type { Item } from "../shared.ts";
import { useLinked } from "./refs.ts";
import { Offers } from "./skills.tsx";
import { nameAt, offered, withLink } from "./typed-link.ts";

const WHAT = { conversation: "conversation", note: "note", link: "link", image: "picture", file: "file", ref: "reference" } as const;

/** The list of boxes while a name is typed after "[[" in a note. Used as the list of skills is. */
export function useNames(text: string, set: (text: string) => void, box: RefObject<HTMLTextAreaElement | null>, note: Item) {
  const linked = useLinked();
  const [caret, setCaret] = useState(-1);
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState(false);
  const id = useId();
  const typed = caret < 0 ? undefined : nameAt(text, caret);
  const open = typed !== undefined && !shut;
  const found = open ? offered(typed, note, linked).flatMap((one) => { const name = nameTo(one, note.tab, linked.boxes, linked.tabs); return name ? [{ ...one, name }] : []; }) : [];
  const on = Math.min(at, found.length - 1);
  useEffect(() => setAt(0), [typed]);
  useEffect(() => { if (typed === undefined) setShut(false); }, [typed === undefined]);
  const next = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (next.current === undefined) return;
    box.current?.setSelectionRange(next.current, next.current);
    next.current = undefined;
  });
  const pick = (name: string) => {
    const made = withLink(text, caret, name);
    next.current = made.caret;
    set(made.text);
    setCaret(made.caret);
    box.current?.focus({ preventScroll: true });
  };
  const keys = (event: KeyboardEvent): boolean => {
    if (!open || event.nativeEvent.isComposing) return false;
    const take = () => { event.preventDefault(); event.stopPropagation(); return true; };
    if (event.key === "Escape") return setShut(true), take();
    if (!found.length || event.shiftKey) return false;
    if (event.key === "ArrowDown") return setAt((on + 1) % found.length), take();
    if (event.key === "ArrowUp") return setAt((on - 1 + found.length) % found.length), take();
    if (event.key === "Enter" || event.key === "Tab") return pick(found[on]!.name), take();
    return false;
  };
  const look = (event: SyntheticEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd } = event.currentTarget;
    setCaret(document.activeElement === event.currentTarget && selectionStart === selectionEnd ? selectionStart : -1);
  };
  const field = {
    onInput: look, onSelect: look, onBlur: () => setCaret(-1),
    "aria-autocomplete": "list" as const, "aria-controls": open ? id : undefined, "aria-activedescendant": open && found[on] ? `${id}-${on}` : undefined,
  };
  const list = open && (
    <Offers id={id} box={box} label="Boxes to link to" on={on} count={found.length} empty="No box has this name. Close it with ]], and a click on the link then offers to make the note.">
      {found.map((one, index) => (
        <button type="button" key={one.id} id={`${id}-${index}`} role="option" tabIndex={-1} aria-selected={index === on}
          onPointerMove={(event) => { if (event.pointerType !== "touch") setAt(index); }} onClick={() => pick(one.name)}>
          <span><b>{one.title}</b><em>{WHAT[one.kind]}{one.tab !== note.tab && ` on ${linked.tabs.find((tab) => tab.id === one.tab)?.name}`}</em></span>
        </button>
      ))}
    </Offers>
  );
  return { keys, field, list };
}
