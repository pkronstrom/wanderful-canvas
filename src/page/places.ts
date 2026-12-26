import { type RefObject, useLayoutEffect } from "react";

/** What scrolls in a box: a conversation, a note, a file and a table. */
const SCROLLS = ".sc,.nv,.ibody,.tb";
/** This near to the end of a conversation, its newest words are followed. */
export const AT_END = 40;
/** How far each box was scrolled, until the page is closed. Only the canvas that is looked at is on the page, so the others would forget it. */
const kept = new Map<string, number>();
/** The answers that were opened and closed in each conversation, for the same reason: they decide how long it is. */
export const keptFolds = new Map<string, Record<string, boolean>>();

const nodeOf = (target: EventTarget | null) => (target as Element | null)?.closest<HTMLElement>("[data-node]");
const keyOf = (node: HTMLElement, el: Element) => `${node.dataset.node} ${el.classList[0]}`;

/** Puts the user back where they were in the boxes of a canvas that comes on the page again. */
export function useKeptPlaces(world: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const map = world.current!;
    const scrollers = () => [...map.querySelectorAll<HTMLElement>("[data-node]")].flatMap((node) => [...new Map([...node.querySelectorAll<HTMLElement>(SCROLLS)].reverse().map((el) => [keyOf(node, el), el]))]);
    const here = new Set([...map.querySelectorAll<HTMLElement>("[data-node]")].map((node) => node.dataset.node));
    /** Not back yet: the words of a file come some time after its box. */
    const due = new Map([...kept].filter(([key]) => here.has(key.slice(0, key.lastIndexOf(" ")))));
    const settle = () => {
      if (due.size) for (const [key, el] of scrollers()) {
        const top = due.get(key);
        if (top === undefined || el.scrollHeight - el.clientHeight < top - 1) continue;
        el.scrollTop = top;
        due.delete(key);
      }
      if (!due.size) words.disconnect();
    };
    const scrolled = ({ target }: Event) => {
      const [el, node] = [target as HTMLElement, nodeOf(target)];
      if (!node || !el.matches(SCROLLS)) return;
      const key = keyOf(node, el);
      if (due.has(key) || node.querySelector(`.${el.classList[0]}`) !== el) return;
      if (el.matches(".sc") && el.scrollHeight - el.scrollTop - el.clientHeight < AT_END) kept.delete(key);
      else kept.set(key, el.scrollTop);
    };
    // Who already does something in a box, or followed a link to an answer in it, is not moved any more.
    const taken = ({ target }: Event) => {
      const id = nodeOf(target)?.dataset.node;
      for (const key of due.keys()) if (key.startsWith(`${id} `)) due.delete(key);
    };
    const words = new MutationObserver(settle);
    words.observe(map, { childList: true, subtree: true, characterData: true });
    settle();
    const TAKES = ["wheel", "pointerdown", "keydown", "wanderful:answer"];
    map.addEventListener("scroll", scrolled, true);
    map.addEventListener("load", settle, true); // a picture
    for (const name of TAKES) map.addEventListener(name, taken, { capture: true, passive: true });
    return () => {
      words.disconnect();
      map.removeEventListener("scroll", scrolled, true);
      map.removeEventListener("load", settle, true);
      for (const name of TAKES) map.removeEventListener(name, taken, true);
    };
  }, [world]);
}
