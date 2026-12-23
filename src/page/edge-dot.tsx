import { type ButtonHTMLAttributes, useEffect, useRef, useState } from "react";
import type { Rect } from "./layout.ts";
import { TOUCH } from "./look.ts";

/** How near the pointer has to be to the edge, inside and outside the box, on the screen. */
const INSIDE = 16;
const OUTSIDE = 26;
/** So near to the middle, the dot is in the middle. */
const MIDDLE = 28;
/** The corners are for sizing and for the buttons of the box. */
const CORNER = 26;

/** Where the dot is for a pointer: on the right edge beside it, or nowhere when that is far. All in the measures of the map. */
export function dotAt(rect: Rect, pointer: { x: number; y: number }, zoom: number): number | undefined {
  const [from, middle] = [pointer.x - rect.x - rect.w, rect.y + rect.h / 2];
  if (from < -INSIDE / zoom || from > OUTSIDE / zoom || pointer.y < rect.y || pointer.y > rect.y + rect.h) return undefined;
  const free = Math.max(0, rect.h / 2 - CORNER / zoom);
  const away = Math.max(-free, Math.min(free, pointer.y - middle));
  return Math.abs(away) < MIDDLE / zoom ? middle : middle + away;
}

/** The dot that a line is drawn from. With a mouse it comes only near the edge. After a tap, and with the keyboard, it is in the middle. */
export function EdgeDot({ rect, at, zoom, ...button }: { rect: Rect; at(pointer: { clientX: number; clientY: number }): { x: number; y: number }; zoom(): number } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const [top, setTop] = useState<number>();
  const now = useRef({ rect, at, zoom });
  now.current = { rect, at, zoom };
  useEffect(() => {
    if (TOUCH) return;
    const move = (event: PointerEvent) => {
      // While something is pressed or dragged, it stays where it was taken.
      if (event.buttons) return;
      const { rect, at, zoom } = now.current;
      setTop(dotAt(rect, at(event), zoom()));
    };
    addEventListener("pointermove", move);
    return () => removeEventListener("pointermove", move);
  }, []);
  return <button {...button} className={`port ${TOUCH || top !== undefined ? "" : "away"}`} style={{ left: rect.x + rect.w, top: top ?? rect.y + rect.h / 2 }} />;
}
