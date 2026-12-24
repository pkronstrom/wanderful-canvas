/** What a reference points to: a box, one answer of a conversation, or a whole canvas. Used by the page and the server. */
export type Target = { box: string; answer?: string } | { canvas: string };

const ID = /^[\w-]{1,100}$/;

/** The address of a target. Made of ids alone: the address of the page can hold the key. */
export function addressOf(origin: string, project: string, to: Target): string {
  const ids: Record<string, string> = "canvas" in to ? { canvas: to.canvas } : { box: to.box, ...(to.answer && { answer: to.answer }) };
  return `${origin}/#${new URLSearchParams({ project, ...ids })}`;
}

/** The target that the part after `#` names, and its project. */
export function targetInHash(hash: string): { project: string; to: Target } | undefined {
  const given = new URLSearchParams(hash.replace(/^#/, ""));
  const [project, box, answer, canvas] = ["project", "box", "answer", "canvas"].map((name) => given.get(name) ?? undefined);
  if (!project || !(box || canvas) || [project, box, answer, canvas].some((id) => id !== undefined && !ID.test(id))) return undefined;
  return { project, to: box ? { box, ...(answer && { answer }) } : { canvas: canvas! } };
}

/** The same for a whole address. Where it leads does not count, because the app is reached under several names. */
export function targetInAddress(text: string): { project: string; to: Target } | undefined {
  const url = URL.parse(text.trim());
  return url && /^https?:$/.test(url.protocol) && url.pathname === "/" && !url.search ? targetInHash(url.hash) : undefined;
}

/** How a reference keeps its target, as the text of its box. */
export const targetText = (to: Target): string => ("canvas" in to ? `canvas/${to.canvas}` : ["box", to.box, to.answer].filter(Boolean).join("/"));
export function targetOf(text: string): Target | undefined {
  const [kind, id, answer, ...rest] = text.split("/");
  if (!id || rest.length || !ID.test(id) || (answer !== undefined && !ID.test(answer))) return undefined;
  return kind === "box" ? { box: id, ...(answer && { answer }) } : kind === "canvas" && answer === undefined ? { canvas: id } : undefined;
}
