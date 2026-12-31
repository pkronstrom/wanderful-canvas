/** How things look, kept in this browser. */
// Keep the stored key for Quiet, formerly Hidden.
export const THEMES = { minimal: "Minimal", sprout: "Sprout", hidden: "Quiet", technical: "Technical", transit: "Transit", folio: "Folio" };
/** How boxes look, in every theme. It also says where the colour of a note goes. */
export const BOXES = { header: "With a title bar", strip: "Plain, colour along the top", card: "Plain, coloured all over" };
/** How large the squares are that boxes line up with. A fine one has all the lines of the normal one, so what stands on that stays in line. */
export const GRIDS = { normal: 24, fine: 12 };
export type Look = { theme: keyof typeof THEMES; boxes: keyof typeof BOXES; /** Light or dark. Without a choice, like the device. */ shade?: "light" | "dark"; context: boolean; colours: boolean; /** Boxes line up when they are moved. */ snap: boolean; grid: keyof typeof GRIDS; debug: boolean; text: number };
/** Text sizes to choose from, where 1 is the normal one. */
export const TEXT_SIZES = [0.8, 0.9, 1, 1.15, 1.3, 1.5];
/** The next size up or down, or nothing at the end. */
export const nextSize = (now: number, up: boolean) => (up ? TEXT_SIZES.find((size) => size > now) : TEXT_SIZES.findLast((size) => size < now));

export function readLook(): Look {
  const kept = JSON.parse(localStorage.getItem("look") ?? "{}");
  // Dark was once a theme of its own.
  if (kept.theme === "technical-dark") Object.assign(kept, { theme: "technical", shade: "dark" });
  return { theme: "minimal", boxes: "header", context: true, colours: true, snap: true, grid: "normal", debug: false, text: 1, ...kept };
}

const DARK = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
DARK?.addEventListener("change", () => showLook(readLook()));

export function showLook(look: Look): void {
  document.documentElement.dataset.theme = look.theme;
  document.documentElement.dataset.boxes = look.boxes;
  document.documentElement.toggleAttribute("data-dark", look.shade ? look.shade === "dark" : DARK?.matches === true);
  document.documentElement.style.setProperty("--text", `${look.text}`);
  document.documentElement.toggleAttribute("data-debug", look.debug);
}

export function keepLook(look: Look): void {
  localStorage.setItem("look", JSON.stringify(look));
  showLook(look);
}

/** Fingers, not a mouse. Fields are then not focused by themselves, because that opens the keyboard. */
export const TOUCH = globalThis.matchMedia?.("(pointer: coarse)").matches ?? false;
/** Whether this page is open on the computer that Wanderful runs on. */
export const HERE = /^(127\.0\.0\.1|localhost)$/.test(globalThis.location?.hostname ?? "");
/** Finder opens where the app runs, so this is of no use on a phone. */
export const ON_THIS_MAC = HERE && /Mac/.test(navigator.platform);

/** Keeps the page above the phone's keyboard, which otherwise covers the question field. */
export function followKeyboard(): void {
  const view = window.visualViewport;
  if (!TOUCH || !view) return;
  const fit = () => {
    if (view.scale !== 1) return;
    document.documentElement.style.setProperty("--page", `${view.height}px`);
    scrollTo(0, 0);
  };
  view.addEventListener("resize", fit);
  // Safari also moves the page up by itself, to where it thinks the field is.
  view.addEventListener("scroll", () => view.scale === 1 && view.offsetTop + scrollY > 0 && fit());
  fit();
}
