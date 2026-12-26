/** So many letters on each side of a place tell it from others. Fewer do when there are signs of Markdown between them. */
const AROUND = [24, 12, 6, 3];

const count = (text: string, words: string, until: number) => {
  let found = 0;
  for (let at = text.indexOf(words); at >= 0 && at < until; at = text.indexOf(words, at + 1)) found++;
  return found;
};

/**
 * The same place in another form of a text: a note as it is written, and as it is shown. Finds the words around it, and when
 * they stand there several times, the ones that are as many from the start.
 */
export function sameSpot(from: string, at: number, to: string): number | undefined {
  // The end of a line is written in other ways in the two, so only the words of the same line count.
  const [start, end] = [from.lastIndexOf("\n", at - 1) + 1, from.indexOf("\n", at)];
  const last = end < 0 ? from.length : end;
  // Beside a sign, the words on one side of the place are the same in both.
  for (const many of AROUND) for (const [first, until] of [[Math.max(start, at - many), Math.min(last, at + many)], [at, Math.min(last, at + many)], [Math.max(start, at - many), at]] as const) {
    const words = from.slice(first, until);
    if (words.trim().length < 2) continue;
    let [found, left] = [to.indexOf(words), count(from, words, first)];
    if (found < 0) continue;
    for (let next = found; left > 0 && next >= 0; left--) if ((next = to.indexOf(words, next + 1)) >= 0) found = next;
    return found + at - first;
  }
  return undefined;
}

const textsOf = (root: Element) => {
  const [walk, all] = [document.createTreeWalker(root, NodeFilter.SHOW_TEXT), [] as Text[]];
  while (walk.nextNode()) all.push(walk.currentNode as Text);
  return all;
};

/** Where in the text of an element a point on the screen is. */
export function letterAt(root: Element, x: number, y: number): number | undefined {
  const hit = document.caretPositionFromPoint?.(x, y);
  const range = hit ? undefined : document.caretRangeFromPoint?.(x, y);
  const [node, offset] = hit ? [hit.offsetNode, hit.offset] : [range?.startContainer, range?.startOffset];
  if (!node || offset == null || node.nodeType !== Node.TEXT_NODE || !root.contains(node)) return undefined;
  let before = 0;
  for (const text of textsOf(root)) {
    if (text === node) return before + offset;
    before += text.data.length;
  }
  return undefined;
}

/** How high on the screen a letter of the text of an element is. */
export function heightOf(root: Element, at: number): number | undefined {
  let left = at;
  for (const text of textsOf(root)) {
    if (left <= text.data.length) {
      const range = document.createRange();
      range.setStart(text, left);
      return range.getClientRects()[0]?.top;
    }
    left -= text.data.length;
  }
  return undefined;
}

/** The map can be zoomed. */
const zoomOf = (el: HTMLElement) => el.getBoundingClientRect().height / el.offsetHeight || 1;
const COPIED = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "wordSpacing", "tabSize", "textIndent", "textTransform", "paddingTop", "paddingLeft", "paddingRight", "borderTopWidth"] as const;

/** The same for a letter in a field, which the browser does not tell: a copy of its words is as high. */
export function heightInField(field: HTMLTextAreaElement, at: number): number {
  const [copy, look] = [document.createElement("div"), getComputedStyle(field)];
  for (const name of COPIED) copy.style[name] = look[name];
  Object.assign(copy.style, { position: "absolute", visibility: "hidden", boxSizing: "border-box", width: `${field.clientWidth}px`, whiteSpace: "pre-wrap", overflowWrap: "break-word" });
  const letter = document.createElement("span");
  letter.textContent = field.value.slice(at) || ".";
  copy.append(field.value.slice(0, at), letter);
  document.body.append(copy);
  const top = letter.getClientRects()[0]!.top - copy.getBoundingClientRect().top;
  copy.remove();
  return field.getBoundingClientRect().top + (top - field.scrollTop) * zoomOf(field);
}

/** Scrolls what is at one height to another, in the element and then in what it is in, up to its box or page. */
export function bring(el: HTMLElement, from: number, to: number): void {
  let left = (from - to) / zoomOf(el);
  for (let at: HTMLElement | null = el; at && Math.abs(left) > 1; at = at.matches("[data-node], .reader") ? null : at.parentElement) {
    const before = at.scrollTop;
    at.scrollTop += left;
    left -= at.scrollTop - before;
  }
}
