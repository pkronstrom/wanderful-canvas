import { type RefObject, useEffect } from "react";

/** More than this at once is a canvas that changes, not somebody who adds or removes something. */
const MANY = 12;
/** So long after it went, the same box may come back as another element: a draft that was sent. In ms. */
const AGAIN = 1000;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Boxes come and go softly. What is there when the canvas opens just stands there. `leaving` holds what goes, until it is gone. */
export function useArrivals(world: RefObject<HTMLElement | null>, leaving: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const [canvas, lines] = [world.current!, world.current!.querySelector(".edges:not(.inner)")];
    const went = new Map<string, number>();
    let came = 0;
    const boxes = (nodes: NodeList) => [...nodes].filter((one): one is HTMLElement => one instanceof HTMLElement && one.matches(".node[data-node]"));
    const watch = new MutationObserver((changes) => {
      const now = performance.now();
      const [added, removed] = [changes.flatMap((one) => boxes(one.addedNodes)), changes.flatMap((one) => boxes(one.removedNodes))].map((all) => all!.filter((one, i) => all!.indexOf(one) === i));
      // Moved within the canvas, it is both.
      const fresh = added!.filter((one) => one.isConnected && !removed!.some((old) => old.dataset.node === one.dataset.node) && now - (went.get(one.dataset.node!) ?? -Infinity) > AGAIN);
      const gone = removed!.filter((one) => !one.isConnected && !canvas.querySelector(`.node[data-node="${CSS.escape(one.dataset.node!)}"]`));
      for (const one of gone) went.set(one.dataset.node!, now);
      if (still() || fresh.length + gone.length > MANY) return;
      if (fresh.length) came = now;
      for (const one of fresh) one.animate([{ opacity: 0, scale: 0.96 }, {}], { duration: 220, easing: "ease-out" });
      if (now - came < 400) for (const line of changes.flatMap((one) => [...one.addedNodes])) if (line instanceof SVGGElement) line.animate([{ opacity: 0 }, {}], { duration: 300, easing: "ease-out" });
      for (const one of gone) {
        // A page in it would start again.
        for (const page of one.querySelectorAll("iframe")) page.remove();
        delete one.dataset.node;
        one.inert = true;
        leaving.current?.append(one);
        one.animate([{}, { opacity: 0, scale: 0.96 }], { duration: 160, easing: "ease-in" }).finished.catch(() => {}).then(() => one.remove());
      }
    });
    watch.observe(canvas, { childList: true });
    if (lines) watch.observe(lines, { childList: true });
    return () => watch.disconnect();
  }, []);
}
