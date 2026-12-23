import { type ButtonHTMLAttributes, useEffect, useRef, useState } from "react";
import type { Rect } from "./layout.ts";
import { TOUCH } from "./look.ts";

export type Side = "left" | "right" | "top" | "bottom";
/** How near the pointer has to be to a border, inside and outside the box, on the screen. */
const INSIDE = 16;
const OUTSIDE = 26;
/** What is this close outside a border belongs to the box: a field or a bar that floats there. */
const BESIDE = 10;

/** The border that the pointer is near, or nothing when it is far from all. All in the measures of the map. */
export function sideAt(rect: Rect, pointer: { x: number; y: number }, zoom: number): Side | undefined {
  // How far out of the box it is, for each border. Less than nothing is inside.
  const out = { right: pointer.x - rect.x - rect.w, left: rect.x - pointer.x, bottom: pointer.y - rect.y - rect.h, top: rect.y - pointer.y };
  if (Math.max(...Object.values(out)) > OUTSIDE / zoom) return undefined;
  const [side, far] = (Object.entries(out) as [Side, number][]).reduce((best, one) => (one[1] > best[1] ? one : best));
  return far < -INSIDE / zoom ? undefined : side;
}
/** The middle of a border, `by` further out. */
export const middleOf = ({ x, y, w, h }: Rect, side: Side, by = 0) => ({
  x: side === "left" ? x - by : side === "right" ? x + w + by : x + w / 2,
  y: side === "top" ? y - by : side === "bottom" ? y + h + by : y + h / 2,
});

/**
 * The dot that a line is drawn from, in the middle of the border that the pointer is near. After a tap, and with the
 * keyboard, that is the right one. `pick`: a click on it.
 */
export function EdgeDot({ id, rect, at, zoom, pick, ...button }: {
  id: string; rect: Rect; at(pointer: { clientX: number; clientY: number }): { x: number; y: number }; zoom(): number; pick(side: Side): void;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "id">) {
  const [near, setNear] = useState<{ side: Side; by: number }>();
  const now = useRef({ rect, at, zoom });
  now.current = { rect, at, zoom };
  useEffect(() => {
    if (TOUCH) return;
    const look = (event: PointerEvent) => {
      const { rect, at, zoom } = now.current;
      const [spot, z] = [at(event), zoom()];
      const side = sideAt(rect, spot, z);
      if (!side) return undefined;
      const beside = middleOf(rect, side, BESIDE);
      const [x, y] = [event.clientX + (beside.x - spot.x) * z, event.clientY + (beside.y - spot.y) * z];
      // Not over what the box has there itself, such as the question field of the Hidden theme.
      if (document.elementsFromPoint(x, y).some((one) => one.closest<HTMLElement>("[data-node]")?.dataset.node === id)) return undefined;
      // The handle that shows all of a text has the middle of the lower border, so the dot is just under it.
      return { side, by: side === "bottom" && document.querySelector(`[data-node="${CSS.escape(id)}"] .tall`) ? 11 : 0 };
    };
    const move = (event: PointerEvent) => {
      // While something is pressed or dragged, it stays where it was taken.
      if (event.buttons) return;
      const next = look(event);
      setNear((old) => (old?.side === next?.side && old?.by === next?.by ? old : next));
    };
    // The map moves under a pointer that stands still.
    const gone = () => setNear(undefined);
    addEventListener("pointermove", move);
    addEventListener("wheel", gone, { capture: true, passive: true });
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("wheel", gone, true);
    };
  }, [id]);
  const side = near?.side ?? "right";
  const { x, y } = middleOf(rect, side, near?.by);
  return <button {...button} className={`port ${side} ${TOUCH || near ? "" : "away"}`} style={{ left: x, top: y }} onClick={() => pick(side)} />;
}
