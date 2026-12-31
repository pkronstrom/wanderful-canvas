import { marked, type MarkedExtension } from "marked";
import { messageOf, pictureAt } from "./api.ts";

const escape = (text: string) => text.replace(/[&<>"]/g, (one) => `&#${one.charCodeAt(0)};`);
// Text never becomes a picture by itself: loading one from the web can carry words out in its address.
// A form field would be taken out with everything else that can be typed in, so the box is drawn.
/** How checkboxes and pictures are drawn, in answers and in notes. */
export const DRAWN: MarkedExtension = { renderer: { checkbox: ({ checked }) => `<span data-check="${checked ? "yes" : "no"}"></span>`, image: ({ href, text }) => `<span data-picture="${escape(href)}" data-name="${escape(text)}">${escape(text)}</span>` } };
marked.use(DRAWN);

const isWeb = (address: string) => /^[a-z][a-z0-9+.-]*:/i.test(address);
const SHOWN = "pictures:shown";
/** Web pictures that the user asked for. The same address again tells nobody anything new. */
const shown = (): string[] => JSON.parse(localStorage.getItem(SHOWN) ?? "[]");
/** A picture being fetched, or how that went. It is asked for once, however often the words around it are drawn again. */
type Loaded = { address?: string; error?: string; places: Set<() => void> };
export type Pictures = Map<string, Loaded>;
const web: Pictures = new Map();

const element = (tag: string, words: string) => Object.assign(document.createElement(tag), { textContent: words });

function fetchInto(known: Pictures, address: string): Loaded {
  const loaded: Loaded = { places: new Set() };
  known.set(address, loaded);
  void pictureAt(address)
    .then(
      (picture) => {
        // The text was closed in the meantime.
        if (known.get(address) !== loaded) return;
        loaded.address = URL.createObjectURL(picture);
        if (known === web) localStorage.setItem(SHOWN, JSON.stringify([...shown().filter((one) => one !== address), address].slice(-300)));
      },
      (error) => void (loaded.error = messageOf(error)),
    )
    .then(() => {
      if (known.get(address) !== loaded) return;
      for (const draw of loaded.places) draw();
      loaded.places.clear();
    });
  return loaded;
}

/** Shows one picture large, with the others of the same text a click or an arrow key away. */
function enlarge(all: HTMLImageElement[], at: number): void {
  const box = document.createElement("dialog");
  box.className = "big";
  const image = new Image();
  const name = element("p", "");
  const show = (next: number) => {
    at = (next + all.length) % all.length;
    image.src = all[at]!.src;
    image.alt = all[at]!.alt;
    name.textContent = [all[at]!.alt, all.length > 1 ? `${at + 1} of ${all.length}` : ""].filter(Boolean).join(" · ");
  };
  const step = (label: string, sign: string, by: number) => {
    const button = Object.assign(element("button", sign) as HTMLButtonElement, { title: label, ariaLabel: label });
    button.onclick = (event) => (event.stopPropagation(), show(at + by));
    return button;
  };
  box.append(image, name, ...(all.length > 1 ? [step("Previous", "‹", -1), step("Next", "›", 1)] : []));
  box.onclick = () => box.close();
  box.onclose = () => box.remove();
  // The keys are for this picture, not for the canvas under it.
  box.onkeydown = (event) => {
    event.stopPropagation();
    if (all.length > 1 && event.key === "ArrowLeft") show(at - 1);
    if (all.length > 1 && event.key === "ArrowRight") show(at + 1);
  };
  for (const type of ["pointerdown", "pointerup", "wheel"]) box.addEventListener(type, (event) => event.stopPropagation());
  show(at);
  document.body.append(box);
  box.showModal();
}

/** Forgets the pictures of a text that is no longer shown. */
export function dropPictures(own: Pictures): void {
  for (const { address } of own.values()) if (address) URL.revokeObjectURL(address);
  own.clear();
}

/** Puts pictures where an answer or a note names them. `own` are those of this text. */
export function showPictures(root: HTMLElement, own: Pictures): void {
  for (const place of root.querySelectorAll<HTMLElement>("[data-picture]")) {
    const address = place.dataset.picture!;
    const words = place.textContent ?? "";
    const known = isWeb(address) ? web : own;
    const load = () => {
      fetchInto(known, address);
      draw();
    };
    const ask = (label: string) => {
      const button = element("button", label);
      button.className = "lk";
      button.title = address;
      button.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        load();
      };
      return button;
    };
    const draw = () => {
      const loaded = known.get(address);
      if (loaded?.address) {
        const image = new Image();
        image.src = loaded.address;
        image.alt = image.title = words;
        image.draggable = false;
        image.onclick = (event) => {
          // In a link, the link is meant.
          if (image.closest("a")) return;
          event.stopPropagation();
          const all = [...root.querySelectorAll<HTMLImageElement>("[data-picture] img")];
          enlarge(all, all.indexOf(image));
        };
        place.replaceChildren(image);
      } else if (loaded?.error) {
        place.replaceChildren(element("small", `${words || address}: ${loaded.error} `), ...(isWeb(address) ? [ask("Try again")] : []));
      } else if (loaded) {
        loaded.places.add(draw);
        place.replaceChildren(element("small", "Loading the picture…"));
      } else if (!isWeb(address)) load();
      else if (!/^https:/i.test(address) || !URL.canParse(address)) place.replaceChildren(element("small", `${words || "Picture"}: only https addresses can be shown.`));
      else if (shown().includes(address)) load();
      else place.replaceChildren(...(words ? [element("small", `${words} `)] : []), ask(`Show picture from ${new URL(address).hostname}`));
    };
    draw();
  }
}
