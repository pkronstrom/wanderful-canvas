// What an issue, a pull request or a discussion is, read from the two forms in which GitHub gives it: its web service, and its program `gh`.
import { oneLine } from "./words.ts";

export type Kind = "issues" | "pulls" | "discussions";
export type Place = { owner: string; repo: string; kind: Kind; number: string; /** The one comment that the link leads to, such as "issuecomment-12". */ to?: string };
export type Comment = {
  /** As at the end of its address. */
  id: string;
  by: string; bot: boolean; at: string; body: string;
  /** What this person is to the repository, when it is more than a visitor. */
  role?: string;
  /** Only of a review: what it said, such as "approved". */
  review?: string;
  /** Only of a note on a line of code. */
  file?: string; line?: number;
  replyTo?: string;
};
export type File = { path: string; before?: string; more: number; less: number };
export type Thing = {
  title: string; body: string; by: string; at: string; state: string; ended: string;
  labels: string[]; assigned: string[]; milestone: string; category: string;
  /** How many comments there are, when that is known. */
  comments?: number;
  answer?: string;
  /** An issue whose number is really that of a pull request. */
  isPull: boolean;
  pull?: { from: string; into: string; more: number; less: number; files: number; mergedBy: string; notes: number };
};

/** Nothing for all other pages: the front page of a repository, a file, a list or a single commit. */
export function placeOf(address: string): Place | undefined {
  const { hostname, pathname, hash } = new URL(address);
  if (!/^(www\.)?github\.com$/.test(hostname)) return undefined;
  const [, owner, repo, kind, number] = /^\/([\w-]+)\/([\w.-]+)\/(issues|pull|discussions)\/(\d{1,10})(?:\/(?:files|changes|commits|checks))?\/?$/.exec(pathname) ?? [];
  if (!owner || !repo || !number || /^\.+$/.test(repo)) return undefined;
  const to = /^#(issuecomment-\d+|discussioncomment-\d+|pullrequestreview-\d+|discussion_r\d+)$/.exec(hash)?.[1];
  return { owner, repo, kind: kind === "pull" ? "pulls" : (kind as Kind), number, ...(to && { to }) };
}

type Raw = Record<string, unknown>;
export const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const object = (value: unknown): Raw => (isObject(value) ? value : {});
export const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isObject) : []);
const words = (value: unknown) => (typeof value === "string" ? value : "");
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
export const day = (value: unknown) => /^\d{4}-\d{2}-\d{2}/.exec(words(value))?.[0] ?? "";
const names = (value: unknown, field: string) => list(value).map((one) => oneLine(words(one[field]))).filter(Boolean);
/** Someone whose account is gone has no name any more. */
const who = (value: unknown) => oneLine(words(object(value).login)) || "ghost";
const isBot = (value: unknown) => object(value).type === "Bot" || object(value).is_bot === true || /\[bot\]$/.test(words(object(value).login));
const role = (value: unknown) => (/^(OWNER|MEMBER|COLLABORATOR)$/.test(words(value)) ? words(value).toLowerCase() : undefined);
const small = (value: unknown) => words(value).toLowerCase().replaceAll("_", " ");
/** The end of an address, by which a link can lead to a comment. */
const idIn = (address: unknown) => /#([\w-]+)$/.exec(words(address))?.[1] ?? "";

/** From the web service. */
export function readThing(raw: unknown, kind: Kind): Thing | undefined {
  if (!isObject(raw) || !words(raw.title)) return undefined;
  const merged = day(raw.merged_at);
  return {
    title: words(raw.title), body: words(raw.body), by: who(raw.user), at: day(raw.created_at),
    state: merged ? "merged" : raw.draft === true && raw.state === "open" ? "draft" : [small(raw.state), small(raw.state_reason)].filter(Boolean).join(" as "),
    ended: merged || day(raw.closed_at), labels: names(raw.labels, "name"), assigned: names(raw.assignees, "login"), milestone: words(object(raw.milestone).title), category: words(object(raw.category).name),
    comments: count(raw.comments), answer: idIn(raw.answer_html_url) || undefined, isPull: kind === "issues" && isObject(raw.pull_request),
    ...(kind === "pulls" && { pull: { from: words(object(raw.head).label), into: words(object(raw.base).ref), more: count(raw.additions), less: count(raw.deletions), files: count(raw.changed_files), mergedBy: merged && isObject(raw.merged_by) ? who(raw.merged_by) : "", notes: count(raw.review_comments) } }),
  };
}
export const readComments = (raw: unknown): Comment[] => list(raw).map((one) => ({
  id: idIn(one.html_url), by: who(one.user), bot: isBot(one.user), role: role(one.author_association), at: words(one.submitted_at) || words(one.created_at), body: words(one.body),
  // Only reviews have a state.
  ...(words(one.state) && { review: small(one.state) }),
  ...(words(one.path) && { file: words(one.path), line: count(one.line) || count(one.original_line) || undefined }),
  ...(count(one.parent_id) && { replyTo: `discussioncomment-${count(one.parent_id)}` }),
}));
export const readFiles = (raw: unknown): File[] => list(raw).map((one) => ({ path: words(one.filename) || words(one.path), before: words(one.previous_filename) || undefined, more: count(one.additions), less: count(one.deletions) })).filter(({ path }) => path);

/** From what `gh` prints, which has everything at once. */
export function readPrinted(printed: string, kind: Kind): { thing: Thing; comments: Comment[]; files: File[] } | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(printed);
  } catch {}
  if (!isObject(raw) || !words(raw.title)) return undefined;
  const merged = day(raw.mergedAt);
  const said = (one: Raw): Comment => ({ id: idIn(one.url), by: who(one.author), bot: isBot(one.author), role: role(one.authorAssociation), at: words(one.submittedAt) || words(one.createdAt), body: words(one.body), ...(words(one.state) && { review: small(one.state) }) });
  return {
    thing: {
      title: words(raw.title), body: words(raw.body), by: who(raw.author), at: day(raw.createdAt),
      state: raw.isDraft === true && raw.state === "OPEN" ? "draft" : [small(raw.state), small(raw.stateReason)].filter(Boolean).join(" as "),
      ended: merged || day(raw.closedAt), labels: names(raw.labels, "name"), assigned: names(raw.assignees, "login"), milestone: words(object(raw.milestone).title), category: "", isPull: false, comments: list(raw.comments).length,
      ...(kind === "pulls" && { pull: { from: words(raw.headRefName), into: words(raw.baseRefName), more: count(raw.additions), less: count(raw.deletions), files: count(raw.changedFiles), mergedBy: merged && isObject(raw.mergedBy) ? who(raw.mergedBy) : "", notes: 0 } }),
    },
    comments: [...list(raw.comments), ...list(raw.reviews)].map(said), files: readFiles(raw.files),
  };
}
