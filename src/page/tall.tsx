import { useEffect, useRef, useState } from "react";
import type { NodeLayout } from "../shared.ts";
import { useCommands } from "./commands.ts";

/**
 * What can be shown whole takes this mark, and the handle of its box then fits the box to it. Nothing given: it is as
 * high as its words or its picture. What has no height of its own says how high it would be.
 */
export const whole = (height?: number) => ({ "data-whole": height === undefined ? "" : `${Math.ceil(height)}` });
const marked = (node: HTMLElement) => [...node.querySelectorAll<HTMLElement>("[data-whole]")];
/** The question field comes and goes with the choice, so this much too high is no reason to offer anything. */
const SPARE = 64;

/**
 * A box of words has a height that it may take, and is lower when it holds less: the question field comes and goes, and would
 * leave an empty strip behind. Only a user who pulls its corner past the words gets the empty room, which it then keeps.
 */
export const wordsHeight = (node: HTMLElement | null | undefined) => (node?.dataset.words !== undefined ? bestHeight(node) : Infinity);

/** How high a box has to be to show all that is in it, and no higher. */
export function bestHeight(node: HTMLElement): number {
  const parts = marked(node);
  const scrolled = parts.map((one) => one.scrollTop);
  const { height, maxHeight } = node.style;
  // For a moment, before anything is drawn, it takes the height that it would have by itself.
  node.style.height = "auto";
  node.style.maxHeight = "none";
  const best = parts.reduce((sum, one) => sum + (one.dataset.whole ? Number(one.dataset.whole) - one.clientHeight : 0), node.offsetHeight);
  node.style.height = height;
  node.style.maxHeight = maxHeight;
  parts.forEach((one, i) => (one.scrollTop = scrolled[i]!));
  return Math.ceil(best);
}
/** Whether something is out of sight. Asked often, so it does not touch the box. */
const cut = (one: HTMLElement) => {
  const full = Number(one.dataset.whole) || (one instanceof HTMLImageElement && one.naturalWidth ? (one.clientWidth * one.naturalHeight) / one.naturalWidth : one.scrollHeight);
  return full > one.clientHeight + 4;
};

/** The thicker piece in the middle of the lower edge: it fits the box to what is in it. Every open box has it, and it shows when that would change something. It comes before the question field, so that it never lies over it. */
export function TallHandle({ id, title, layout }: { id: string; title: string; layout?: NodeLayout }) {
  const act = useCommands();
  const handle = useRef<HTMLButtonElement>(null);
  const place = useRef<HTMLSpanElement>(null);
  const [offer, setOffer] = useState<"more" | "less">();
  const nodeOf = () => place.current!.closest<HTMLElement>(".node")!;
  const sized = layout?.h !== undefined;
  useEffect(() => {
    const node = nodeOf();
    let frame = 0;
    // Words come in one by one while an agent writes, so look once for each picture on the screen.
    const look = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const parts = marked(node);
        // Only a box that was given a height can be too high for its words.
        const loose = () => parts.length > 0 && (sized || parts.some((one) => one.dataset.whole)) && node.offsetHeight - bestHeight(node) > SPARE;
        setOffer(parts.some(cut) ? "more" : loose() ? "less" : undefined);
      });
    };
    const [size, words] = [new ResizeObserver(look), new MutationObserver(look)];
    size.observe(node);
    words.observe(node, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["open", "data-whole"] });
    node.addEventListener("load", look, true); // a picture
    look();
    return () => { cancelAnimationFrame(frame); size.disconnect(); words.disconnect(); node.removeEventListener("load", look, true); };
  }, [sized]);
  const fit = () => {
    act.arrange([{ ...layout, id, h: bestHeight(nodeOf()), roomy: undefined }]);
    handle.current?.blur();
  };
  const says = offer === "more" ? "Show all of it" : "Fit to what is in it";
  return <span ref={place} className="grip">{offer && <button ref={handle} className="tall" title={says} aria-label={`${says}: ${title}`} onClick={fit} />}</span>;
}
