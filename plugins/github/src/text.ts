// The text of an issue, a pull request or a discussion. An agent first gets its start and its headings, so the facts come first,
// and everything that can be long has a heading that says what is under it.
import type { Comment, File, Place, Thing } from "./github.ts";
import { day } from "./github.ts";
import { oneLine, plain, quote } from "./words.ts";

const MOST = { body: 20_000, comment: 8_000, files: 300, names: 15, all: 800_000 };
const KINDS = { issues: "Issue", pulls: "Pull request", discussions: "Discussion" };
const PAGES = { issues: "issues", pulls: "pull", discussions: "discussions" };
export const addressOf = ({ owner, repo, kind, number }: Place) => `https://github.com/${owner}/${repo}/${PAGES[kind]}/${number}`;

const some = (names: string[]) => [...names.slice(0, MOST.names).map((one) => plain(one, 60)), ...(names.length > MOST.names ? [`${names.length - MOST.names} more`] : [])].join(", ");
const person = ({ by, role }: Comment) => `${plain(by, 60)}${role ? ` (${role})` : ""}`;
/** A review that says nothing but its state is a fact, not something to read. */
const isEmpty = ({ review, body }: Comment) => !!review && !body.trim();

/** Answers right after what they answer to, and the rest by time. */
function inOrder(comments: Comment[]): Comment[] {
  const byTime = comments.toSorted((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const known = new Set(byTime.map(({ id }) => id));
  const isReply = ({ id, replyTo }: Comment) => !!replyTo && replyTo !== id && known.has(replyTo);
  const replies = Map.groupBy(byTime.filter(isReply), ({ replyTo }) => replyTo!);
  return byTime.filter((one) => !isReply(one)).flatMap((one) => [one, ...(replies.get(one.id) ?? [])]);
}

/** Who said what in the end: only the last word of each counts. */
function verdicts(comments: Comment[]): string[] {
  const last = new Map<string, string>();
  for (const { by, review } of comments) if (review && /^(approved|changes requested|dismissed)$/.test(review)) last.set(by, review);
  const those = (review: string) => [...last].flatMap(([by, said]) => (said === review ? [by] : []));
  return [["Approved by", those("approved")], ["Changes requested by", those("changes requested")]].flatMap(([label, names]) => (names!.length ? [`${label as string} ${some(names as string[])}`] : []));
}

/** `missing`: what could not be read or was too much, in words. */
export function textOf(place: Place, thing: Thing, all: Comment[], files: File[], missing: string[]): { title: string; text: string } {
  const address = addressOf(place);
  const { pull } = thing;
  // What machines post is mostly the same everywhere. One that the link leads to is there for a reason.
  const bots = all.filter(({ bot, id, body }) => bot && body.trim() && id !== place.to);
  const people = all.filter((one) => !one.bot || one.id === place.to);
  const talk = inOrder(people.filter((one) => !one.file && !isEmpty(one)));
  const notes = people.filter(({ file }) => file);
  const headings = new Map<string, string>();
  const parts: string[] = [];
  let size = 0, tooMuch = 0;
  const say = (one: Comment) => {
    const said = quote(one.body, MOST.comment, one.id ? `${address}#${one.id}` : address);
    if ((size += said.length) <= MOST.all) return said;
    tooMuch++;
    return `(Left out, because all of it together is too long. It is at ${one.id ? `${address}#${one.id}` : address})`;
  };

  talk.forEach((one, at) => {
    const reply = one.replyTo && headings.has(one.replyTo) ? `, reply to ${/^\w+ \d+/.exec(headings.get(one.replyTo)!)![0]}` : "";
    const heading = `${one.review ? "Review" : "Comment"} ${at + 1} by ${person(one)}, ${day(one.at)}${one.review && one.review !== "commented" ? `, ${plain(one.review, 40)}` : ""}${reply}${thing.answer && one.id === thing.answer ? ", chosen as the answer" : ""}`;
    if (one.id) headings.set(one.id, heading);
    parts.push(`## ${heading}`, say(one));
  });
  for (const [file, those] of Map.groupBy(notes, ({ file }) => file!)) {
    const heading = `Notes on the code in ${plain(file)}`;
    parts.push(`## ${heading}`);
    for (const one of those.toSorted((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) {
      if (one.id) headings.set(one.id, heading);
      parts.push(`${person(one)}, ${day(one.at)}${one.line ? `, line ${one.line}` : ""}:`, say(one));
    }
  }

  const to = place.to && headings.get(place.to);
  const left = [...missing, ...(tooMuch ? [`the words of ${tooMuch} comments, because all of it together is too long`] : []), ...(bots.length ? [`${bots.length} ${bots.length === 1 ? "comment" : "comments"} by programs (${some([...new Set(bots.map(({ by }) => by))])})`] : []), ...(files.length ? ["the changed lines themselves"] : [])];
  const facts = [
    [KINDS[place.kind], plain(thing.state, 60), `opened by ${plain(thing.by, 60)} on ${thing.at}`, thing.ended && `${thing.state === "merged" ? "merged" : "closed"} on ${thing.ended}${pull?.mergedBy ? ` by ${plain(pull.mergedBy, 60)}` : ""}`].filter(Boolean).join(" · "),
    pull && `${pull.files} ${pull.files === 1 ? "file" : "files"} changed, +${pull.more} -${pull.less} · from ${plain(pull.from, 100)} into ${plain(pull.into, 100)}`,
    ...verdicts(people),
    thing.category && `Category: ${plain(thing.category, 60)}`,
    thing.labels.length && `Labels: ${some(thing.labels)}`,
    thing.assigned.length && `Assigned to: ${some(thing.assigned)}`,
    thing.milestone && `Milestone: ${plain(thing.milestone, 60)}`,
    `Comments: ${thing.comments ?? talk.length}${thing.answer ? `. The answer: ${headings.get(thing.answer) ?? "not among those here"}` : ""}`,
    address,
    place.to && (to ? `The link leads to: ${to}` : "The link leads to a comment that is not here."),
    left.length && `Left out: ${left.join("; ")}.`,
  ].filter(Boolean);

  const listed = files.slice(0, MOST.files).map(({ path, before, more, less }) => `- ${plain(path)} +${more} -${less}${before ? ` (was ${plain(before)})` : ""}`);
  const total = Math.max(pull?.files ?? 0, files.length);
  if (listed.length && total > listed.length) listed.push(`- (${total - listed.length} more files are not listed.)`);
  const title = oneLine(thing.title).slice(0, 300);
  const name = `${place.owner}/${place.repo}#${place.number}`;
  return {
    title: `${title} (${name})`,
    text: `${[`# ${plain(title)} (${plain(name)})`, facts.join("\n"), "## Description", thing.body.trim() ? quote(thing.body, MOST.body, address) : "(There is none.)", ...(listed.length ? ["## Files changed", listed.join("\n")] : []), ...parts].join("\n\n")}\n`,
  };
}
