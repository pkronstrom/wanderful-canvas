/** How things look, kept in this browser. */
export type Look = { theme: "minimal" | "technical"; context: boolean; colours: boolean; debug: boolean };

export function readLook(): Look {
  return { theme: "minimal", context: true, colours: true, debug: false, ...JSON.parse(localStorage.getItem("look") ?? "{}") };
}

export function showLook(look: Look): void {
  document.documentElement.dataset.theme = look.theme;
  document.documentElement.toggleAttribute("data-debug", look.debug);
}

export function keepLook(look: Look): void {
  localStorage.setItem("look", JSON.stringify(look));
  showLook(look);
}
