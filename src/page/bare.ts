import { useEffect, useState } from "react";

export const ON_A_MAC = /Mac/.test(globalThis.navigator?.platform ?? "");

/**
 * The bare look, which the page calls "Whiteboard": a canvas with only what is in the boxes. Option (Alt) shows all frames and lines while it is held. It types
 * nothing by itself, so it also works while the question field has the focus, and it already means "put it exactly here" while dragging.
 */
export const PEEK_KEY = ON_A_MAC ? "⌥ Option" : "Alt";
/** Not at once: Option is also a part of typing signs such as @, and of shortcuts. */
const HOLD = 200;
type Key = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey">;
/** Whether this key, pressed now, begins a look at the frames. Any other one ends it. */
export const isPeek = ({ key, ctrlKey, metaKey, shiftKey }: Key) => key === "Alt" && !ctrlKey && !metaKey && !shiftKey;

export function usePeek(on: boolean): boolean {
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let shown = false;
    const show = (now: boolean) => { clearTimeout(timer); shown = now; setPeek(now); };
    const down = (event: KeyboardEvent) => {
      if (!isPeek(event)) return show(false);
      if (!event.repeat) timer = setTimeout(() => show(true), HOLD);
    };
    const up = (event: KeyboardEvent) => {
      // Windows would go to the menu of the browser.
      if (event.key === "Alt" && shown) event.preventDefault();
      show(false);
    };
    const away = () => show(false);
    addEventListener("keydown", down, true);
    addEventListener("keyup", up, true);
    addEventListener("blur", away);
    return () => {
      show(false);
      removeEventListener("keydown", down, true);
      removeEventListener("keyup", up, true);
      removeEventListener("blur", away);
    };
  }, [on]);
  return peek;
}

type Line = { from: string; to: string; lit: boolean };
/** The lines of the bare look: none, or those of the chosen box. `way`: the conversations that lead to it. */
export const ownLines = <T extends Line>(lines: T[], active: string, way: ReadonlySet<string>): T[] =>
  active ? lines.filter((line) => line.lit || line.from === active || line.to === active || (way.has(line.from) && way.has(line.to))) : [];
