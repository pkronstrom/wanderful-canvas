import { useEffect, useRef, useState } from "react";
import type { NodeLayout } from "../shared.ts";
import { useCommands } from "./commands.ts";

/** What scrolls in a box, so how much of it is out of sight. */
const SCROLLS = ".sc, .ibody, .nv";
/** A box that is higher than this was made so. */
export const USUAL = 430;
/** The heights from before, to go back to. */
const before = new Map<string, { from?: number; to: number }>();

/** How high a box has to be to show all of its words. */
export const fullHeight = (node: HTMLElement) =>
  [...node.querySelectorAll(SCROLLS)].reduce((sum, one) => sum + Math.max(0, one.scrollHeight - one.clientHeight), node.offsetHeight);

/** The thicker piece in the middle of the lower edge: it makes a box as high as its words, and back again. */
export function TallHandle({ id, title, layout }: { id: string; title: string; layout?: NodeLayout }) {
  const act = useCommands();
  const handle = useRef<HTMLButtonElement>(null);
  const place = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  const nodeOf = () => place.current!.closest<HTMLElement>(".node")!;
  useEffect(() => {
    const node = nodeOf();
    let frame = 0;
    // Words come in one by one while an agent writes, so look once for each picture on the screen.
    const look = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setCut(fullHeight(node) > node.offsetHeight + 4)); };
    const [size, words] = [new ResizeObserver(look), new MutationObserver(look)];
    size.observe(node);
    words.observe(node, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["open"] });
    look();
    return () => { cancelAnimationFrame(frame); size.disconnect(); words.disconnect(); };
  }, []);
  const grown = !cut && !!layout?.h && (layout.h > USUAL || layout.h === before.get(id)?.to);
  const change = () => {
    const to = Math.ceil(fullHeight(nodeOf()));
    const h = cut ? to : before.get(id)?.from;
    if (cut) before.set(id, { from: layout?.h, to });
    act.arrange([{ ...layout, id, h }]);
    handle.current?.blur();
  };
  const says = cut ? "Show all of it" : "Back to its usual height";
  return (
    <span ref={place}>{(cut || grown) && <button ref={handle} className="tall" title={says} aria-label={`${says}: ${title}`} onClick={change} />}</span>
  );
}
