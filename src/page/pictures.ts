import { marked } from "marked";
import { messageOf, pictureAt } from "./api.ts";

const escape = (text: string) => text.replace(/[&<>"]/g, (one) => `&#${one.charCodeAt(0)};`);
// Text never becomes a picture by itself: loading one from the web can carry words out in its address.
marked.use({ renderer: { image: ({ href, text }) => `<span data-picture="${escape(href)}">${escape(text)}</span>` } });

const isWeb = (address: string) => /^[a-z][a-z0-9+.-]*:/i.test(address);
const SHOWN = "pictures:shown";
/** Web pictures that the user asked for. The same address again tells nobody anything new. */
const shown = (): string[] => JSON.parse(localStorage.getItem(SHOWN) ?? "[]");
const web = new Map<string, string>();

const element = (tag: string, words: string) => Object.assign(document.createElement(tag), { textContent: words });

/** Puts pictures where an answer or a note names them. `own` are those of this text that were loaded already. */
export function showPictures(root: HTMLElement, own: Map<string, string>): void {
  for (const place of root.querySelectorAll<HTMLElement>("[data-picture]")) {
    const address = place.dataset.picture!;
    const words = place.textContent ?? "";
    const known = isWeb(address) ? web : own;
    const draw = (from: string) => {
      const image = new Image();
      image.src = from;
      image.alt = image.title = words;
      image.draggable = false;
      place.replaceChildren(image);
    };
    const load = async () => {
      place.replaceChildren(element("small", "Loading the picture…"));
      try {
        const made = URL.createObjectURL(await pictureAt(address));
        known.set(address, made);
        draw(made);
        return true;
      } catch (error) {
        place.replaceChildren(element("small", `${words || address}: ${messageOf(error)} `));
        if (isWeb(address)) place.append(ask("Try again"));
        return false;
      }
    };
    const ask = (label: string) => {
      const button = element("button", label);
      button.className = "lk";
      button.title = address;
      button.onclick = async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (await load()) localStorage.setItem(SHOWN, JSON.stringify([...shown().filter((one) => one !== address), address].slice(-300)));
      };
      return button;
    };
    const ready = known.get(address);
    if (ready) draw(ready);
    else if (!isWeb(address)) void load();
    else if (!/^https:/i.test(address) || !URL.canParse(address)) place.replaceChildren(element("small", `${words || "Picture"}: only https addresses can be shown.`));
    else if (shown().includes(address)) void load();
    else place.replaceChildren(...(words ? [element("small", `${words} `)] : []), ask(`Show picture from ${new URL(address).hostname}`));
  }
}
