/** A scroll goes on for as long as it does not rest, also while a trackpad lets it run out. */
const RESTS = 250;
/** Further than a hand shakes: the pointer was moved to something else. */
const MOVED = 10;

type At = { timeStamp: number; clientX: number; clientY: number };
/** Whether this belongs to the same scroll as the one before it. `from`: where that scroll began. */
export const goesOn = (last: number, from: At, now: At) => now.timeStamp - last < RESTS && Math.hypot(now.clientX - from.clientX, now.clientY - from.clientY) < MOVED;

const canScroll = (el: Element, way: "X" | "Y") => {
  const room = way === "X" ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
  return room > 1 && /auto|scroll/.test(getComputedStyle(el)[`overflow${way}`]);
};
/** The nearest thing that can scroll that way, from what is under the pointer up to `top`. */
function scroller(target: Element, top: Element, way: "X" | "Y"): Element | undefined {
  for (let el: Element | null = target; el && el !== top; el = el.parentElement) if (canScroll(el, way)) return el;
  return undefined;
}

/**
 * What a scroll moves: the canvas, or something in a box. What it starts on keeps it, so the canvas does not stop when a long note
 * comes under the pointer, and does not run away under one that is read. Gives true when the canvas is to move.
 */
export function wheelOwner(top: Element): (event: WheelEvent) => boolean {
  let now: { from: At; last: number; el?: Element; way: "X" | "Y" } | undefined;
  return (event) => {
    const target = event.target as Element;
    if (!now || !goesOn(now.last, now.from, event) || (now.el && !now.el.isConnected)) {
      const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? scroller(target, top, "X") : undefined;
      const el = sideways ?? scroller(target, top, "Y");
      now = { from: event, last: event.timeStamp, el, way: sideways ? "X" : "Y" };
    }
    now.last = event.timeStamp;
    if (!now.el) return true;
    // The browser scrolls it by itself, except when it would do something else with this: go back a page, or scroll what came under the pointer.
    const [along, across] = now.way === "X" ? [event.deltaX, event.deltaY] : [event.deltaY, event.deltaX];
    if (now.el.contains(target) && scroller(target, top, now.way) === now.el && Math.abs(along) >= Math.abs(across)) return false;
    event.preventDefault();
    if (now.way === "X") now.el.scrollLeft += along;
    else now.el.scrollTop += along;
    return false;
  };
}
