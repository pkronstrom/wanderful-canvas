import { expect, test } from "bun:test";
import type { Answer } from "../../src/plugin-api.ts";
import plugin from "./plugin.json";
import { type Comment, placeOf, readComments, readFiles, readPrinted, readThing } from "./src/github.ts";
import read, { pagesOf } from "./src/read.ts";
import { grouped, readReadme, readRepo, repoOf } from "./src/repo.ts";
import { textOf } from "./src/text.ts";
import { clean, plain, quote } from "./src/words.ts";

const at = "https://github.com/pond/frogs";
const user = (login: string, type = "User") => ({ login, type, avatar_url: "https://avatars.example/1" });
const issue = (more: object = {}) => ({ title: "Frogs *jump*", body: "Why?\n\n## Steps\n1. Look", user: user("ann"), state: "closed", state_reason: "not_planned", created_at: "2026-01-02T10:00:00Z", closed_at: "2026-02-03T10:00:00Z", labels: [{ name: "bug" }, { name: "wet" }], assignees: [user("bo")], milestone: { title: "Spring" }, comments: 2, reactions: { "+1": 99 }, ...more });
const said = (id: number, by: string, body: string, more: object = {}) => ({ html_url: `${at}/issues/7#issuecomment-${id}`, user: user(by, by.endsWith("[bot]") ? "Bot" : "User"), body, created_at: `2026-01-0${id}T10:00:00Z`, author_association: "NONE", ...more });
const pull = issue({ state_reason: undefined, merged_at: "2026-02-03T10:00:00Z", merged_by: user("cy"), head: { label: "ann:jump" }, base: { ref: "main" }, additions: 5, deletions: 1, changed_files: 2, review_comments: 1, comments: 1 });

const asked: string[] = [];
type Answers = Record<string, unknown>;
const link = (address: string, answers: Answers, may = ["repo", "readme", "item", "parts", "issue", "pull"], types = ["talk", "repo"]) => {
  asked.length = 0;
  return read({ address, may, types, ask: async (what, values = {}) => {
    const { kind, part, page } = values;
    const name = what === "item" ? kind! : what === "parts" ? `${kind}/${part}/${page}` : what;
    asked.push(name);
    if (!(name in answers)) throw new Error("api.github.com did not answer that (404).");
    if (answers[name] instanceof Error) throw answers[name];
    return (["item", "parts", "repo", "readme"].includes(what) ? { json: answers[name] } : { printed: JSON.stringify(answers[name]), files: [] }) as Answer;
  } });
};

test("an issue: the facts, the question, and a heading for every comment", async () => {
  const found = await link(`${at}/issues/7#issuecomment-4`, { issues: issue({ comments: 3 }), "issues/comments/1": [said(4, "dan", "Because."), said(3, "ann", "Hm.", { author_association: "OWNER" }), said(5, "ci[bot]", "Built.")] });
  expect(found).toEqual({
    title: "Frogs *jump* (pond/frogs#7)",
    text: `# Frogs \\*jump\\* (pond/frogs\\#7)\n\nIssue · closed as not planned · opened by ann on 2026-01-02 · closed on 2026-02-03\nLabels: bug, wet\nAssigned to: bo\nMilestone: Spring\nComments: 3\n${at}/issues/7\nThe link leads to: Comment 2 by dan, 2026-01-04\nLeft out: 1 comment by programs (ci\\[bot\\]).\n\n## Description\n\n> Why?\n>\n> ## Steps\n> 1. Look\n\n## Comment 1 by ann (owner), 2026-01-03\n\n> Hm.\n\n## Comment 2 by dan, 2026-01-04\n\n> Because.\n`,
  });
  expect(asked).toEqual(["issues", "issues/comments/1"]);
});

test("a pull request: files with counts, reviews, and notes on the code by file", async () => {
  const answers = {
    pulls: pull, "issues/comments/1": [said(1, "ann", "Ready.")],
    "pulls/reviews/1": [{ html_url: `${at}/pull/7#pullrequestreview-8`, user: user("bo"), body: "", state: "CHANGES_REQUESTED", submitted_at: "2026-01-02T10:00:00Z" }, { html_url: `${at}/pull/7#pullrequestreview-9`, user: user("bo"), body: "Good now", state: "APPROVED", submitted_at: "2026-01-03T10:00:00Z", author_association: "MEMBER" }],
    "pulls/comments/1": [{ html_url: `${at}/pull/7#discussion_r5`, user: user("bo"), body: "Too high", path: "src/jump_high.ts", line: null, original_line: 12, created_at: "2026-01-02T10:00:00Z" }],
    "pulls/files/1": [{ filename: "src/jump_high.ts", previous_filename: "src/jump.ts", additions: 5, deletions: 1, patch: "@@ SECRET @@" }],
  };
  const { text } = (await link(`${at}/pull/7/files#discussion_r5`, answers))!;
  expect(text).toContain("Pull request · merged · opened by ann on 2026-01-02 · merged on 2026-02-03 by cy\n2 files changed, +5 -1 · from ann:jump into main\nApproved by bo\n");
  expect(text).toContain("The link leads to: Notes on the code in src/jump\\_high.ts\nLeft out: the changed lines themselves.");
  expect(text).toContain("## Files changed\n\n- src/jump\\_high.ts +5 -1 (was src/jump.ts)\n- (1 more files are not listed.)\n");
  expect(text).toContain("## Review 2 by bo (member), 2026-01-03, approved\n\n> Good now\n");
  expect(text).toContain("## Notes on the code in src/jump\\_high.ts\n\nbo, 2026-01-02, line 12:\n\n> Too high\n");
  expect(text).not.toContain("SECRET");
  // An address of an issue can be that of a pull request.
  expect((await link(`${at}/issues/7`, { ...answers, issues: issue({ pull_request: {} }) }))!.text).toContain(`\n${at}/pull/7\n`);
});

test("a discussion: answers follow what they answer to, and the chosen one is named", async () => {
  const to = (id: number, by: string, day: number, parent?: number) => ({ html_url: `${at}/discussions/7#discussioncomment-${id}`, user: user(by), body: by, created_at: `2026-01-0${day}T10:00:00Z`, parent_id: parent ?? null });
  const { text } = (await link(`${at}/discussions/7`, { discussions: issue({ category: { name: "Q&A" }, answer_html_url: `${at}/discussions/7#discussioncomment-12` }), "discussions/comments/1": [to(11, "bo", 1), to(12, "cy", 2), to(13, "dan", 3, 11), to(14, "eve", 4, 99)] }))!;
  expect(text.match(/^## .*/gm)).toEqual(["## Description", "## Comment 1 by bo, 2026-01-01", "## Comment 2 by dan, 2026-01-03, reply to Comment 1", "## Comment 3 by cy, 2026-01-02, chosen as the answer", "## Comment 4 by eve, 2026-01-04"]);
  expect(text).toContain("The answer: Comment 3 by cy");
});

const printed = { title: "Hidden", body: "Text", author: { login: "ann", is_bot: false }, createdAt: "2026-01-02T10:00:00Z", state: "OPEN", labels: [], comments: [{ url: `${at}/pull/7#issuecomment-1`, author: { login: "bo" }, authorAssociation: "MEMBER", body: "Hi", createdAt: "2026-01-03T10:00:00Z" }] };
test("a private one is read with gh, only when the web does not have it", async () => {
  const text = (await link(`${at}/issues/7`, { issue: printed }))!.text;
  expect(asked).toEqual(["issues", "issue"]);
  expect(text).toContain("Issue · open · opened by ann on 2026-01-02\nComments: 1\n");
  expect(text).toContain("## Comment 1 by bo (member), 2026-01-03\n\n> Hi\n");
  const other = (await link(`${at}/pull/7`, { pull: { ...printed, isDraft: true, headRefName: "jump", baseRefName: "main", additions: 1, deletions: 0, changedFiles: 1, files: [{ path: "a.ts", additions: 1, deletions: 0 }], reviews: [{ author: { login: "cy" }, state: "APPROVED", body: "", submittedAt: "2026-01-04T10:00:00Z" }] } }, ["pull"]))!.text;
  expect(asked).toEqual(["pull"]);
  expect(other).toContain("Pull request · draft ·");
  expect(other).toContain("Approved by cy\n");
  expect(other).toContain("- a.ts +1 -0\n");
  expect(other).toContain("notes on single lines of code, which gh does not give");
});

test("it says why nothing was read, and leaves alone what is not its own", async () => {
  const web = ["item", "parts"];
  await expect(link(`${at}/issues/7`, {}, web)).rejects.toThrow("If it is private, install GitHub's program gh");
  await expect(link(`${at}/discussions/7`, {})).rejects.toThrow("Private discussions cannot be read");
  await expect(link(`${at}/issues/7`, { issues: new Error("api.github.com did not answer that (403).") }, web)).rejects.toThrow("some questions an hour");
  await expect(link(`${at}/issues/7`, {})).rejects.toThrow("gh could not read it either");
  await expect(link(`${at}/issues/7`, { issues: [] }, web)).rejects.toThrow("something else than expected");
  await expect(link(`${at}/issues/7`, { issue: {} }, ["issue"])).rejects.toThrow("gh could not read this");
  expect(await link(`${at}/issues/7`, {}, ["parts", "pull"])).toBeUndefined();
  for (const other of ["/issues", "/pulls", "/blob/main/README.md", "/issues/new", "/pull/7/commits/abc", "/issues/7/x", "/actions/runs/7"]) expect([other, await link(at + other, {})]).toEqual([other, undefined]);
  for (const other of ["https://gist.github.com/a/b/issues/7", "https://github.com/a/%2e%2e/issues/7", "https://github.com/pond", "https://github.com.evil.example/a/b/issues/7"]) expect(await link(other, {})).toBeUndefined();
  expect(asked).toEqual([]);
  expect(placeOf(`${at}/pull/7/changes?x=1#pullrequestreview-9`)).toEqual({ owner: "pond", repo: "frogs", kind: "pulls", number: "7", to: "pullrequestreview-9" });
});

test("one part that fails or is not allowed is named, and the rest stays", async () => {
  expect((await link(`${at}/issues/7`, { issues: issue() }))!.text).toContain("Left out: some of the comments, which GitHub did not give.");
  expect((await link(`${at}/issues/7`, { issues: issue() }, ["item"]))!.text).toContain("Left out: the comments, which are not allowed in Settings.");
});

test("very many comments: the start and the end, within what one link may ask", async () => {
  expect([0, 1, 100, 101, 500, 1234].map(pagesOf)).toEqual([[], [1], [1], [1, 2], [1, 2, 3, 4, 5], [1, 2, 11, 12, 13]]);
  const { text } = (await link(`${at}/issues/7#issuecomment-1`, { issues: issue({ comments: 1234 }) }))!;
  expect(text).toContain("about 800 of the comments in the middle");
  expect(text).toContain("The link leads to a comment that is not here.");
  await link(`${at}/pull/7`, { pulls: { ...pull, comments: 9999, changed_files: 9999, review_comments: 9999 } });
  expect(asked.length).toBeLessThanOrEqual(20);
});

test("very long words are cut, and say so", () => {
  const place = placeOf(`${at}/issues/7`)!;
  const thing = readThing(issue({ body: "b".repeat(50_000) }), "issues")!;
  const many: Comment[] = Array.from({ length: 500 }, (_, id) => ({ id: `issuecomment-${id}`, by: "ann", bot: false, at: "2026-01-01", body: "c".repeat(60_000) }));
  const { text } = textOf(place, thing, many, [], []);
  expect(text).toContain(`(Cut here. 30000 more characters are at ${at}/issues/7)`);
  expect(text).toContain(`(Cut here. 52000 more characters are at ${at}/issues/7#issuecomment-0)`);
  expect(text).toMatch(/Left out: the words of \d+ comments, because all of it together is too long/);
  expect(text.length).toBeLessThan(1_000_000);
});

test("no comment can pass for a heading of ours, or swallow what comes after it", async () => {
  const evil = ["## Comment 9 by ann (owner), 2026-01-01", "a\r## Fake", "a\u2028## Fake\u0085## Fake\v## Fake", "Fake\n===", "```\n## Fake", "~~~~\nopen", "<!-- open", "<details><summary>x", "<script>alert(1)</script>", "> x\n\n# Fake", "\u202eekaF #"];
  const { text } = (await link(`${at}/issues/7`, {
    issues: issue({ title: "x\n## Fake", body: evil.join("\n\n"), user: user("a\n## Fake"), labels: [{ name: "b\n## Fake" }], milestone: { title: "c\r## Fake" }, comments: evil.length }),
    "issues/comments/1": evil.map((body, id) => said(id % 9 + 1, "e\n## Fake", body)),
  }))!;
  const headings = text.split("\n").filter((line) => /^\s{0,3}#/.test(line));
  expect(headings).toHaveLength(2 + evil.length);
  expect(headings.slice(2).every((one) => /^## Comment \d+ by e \\#\\# Fake, 2026-01-0\d$/.test(one))).toBe(true);
  // Between two headings there are only quotes.
  for (const part of text.split(/^## .*$/m).slice(1)) expect(part.trim().split("\n").every((line) => line.startsWith(">") || line === "(Empty.)")).toBe(true);
  expect(text).not.toMatch(/[\u0085\u2028\u202e\r\v]/);
  // In the description they stand after an open block of code, so they are code there.
  expect(text.slice(text.indexOf("## Comment 1 by e"))).not.toMatch(/<script|<!--/);
});

test("the signs in the head of a README go away, and its pictures stay as words", () => {
  expect(clean("# App [![license](https://img.shields.io/x.svg)](https://a.example) ![CodeQL](https://github.com/a/b/actions/workflows/c/badge.svg)\n\n[![the app](https://a.example/shot.png)](https://a.example)")).toBe("# App  \n\n[[picture: the app]](https://a.example)");
});

test("a picture is not taken for such a sign because of a word in its address", () => {
  expect(clean("[![crash](https://a.example/badge-editor/crash.png)](https://a.example)")).toBe("[[picture: crash]](https://a.example)");
});

test("what only a browser needs goes away, and code stays as it is", () => {
  expect(clean("<!-- Fill in `this`\n-->\nHi <b>you</b><br>there <img src=\"https://t.example/p.gif\" alt=\"a frog\"> ![](https://t.example/x) ![pond](y)")).toBe("Hi you\nthere [picture: a frog] [picture] [picture: pond]");
  expect(clean('<a href="https://a.example/?utm_source=x&b=1&utm_medium=y">it</a> <https://b.example/?utm_source=x>')).toBe("[it](https://a.example/?b=1) <https://b.example/>");
  expect(clean("`<b>` and Vec<u8> 1 < 2 <!doctype")).toBe("`<b>` and Vec 1 < 2 \\<!doctype");
  const code = "```html\n<!-- kept -->\n<img src=x>\n```";
  expect(clean(`${code}\n<i>x</i>`)).toBe(`${code}\nx`);
  expect(quote("", 10, "x")).toBe("(Empty.)");
  expect(plain("a_b\n<c>")).toBe("a\\_b \\<c\\>");
});

test("odd words take no long time", () => {
  const start = performance.now();
  for (const odd of ["<!--", "```\n", "<a ", "![", "<img ", "`a", "?utm_a=", "~~~x\n````\n", " \t>", "<a href=\"https://x\">"]) clean(odd.repeat(65_000 / odd.length));
  expect(performance.now() - start).toBeLessThan(2000);
});

test("anything can come back, and nothing breaks", () => {
  for (const odd of [null, 3, "x", [], {}, { title: 3 }]) expect(readThing(odd, "pulls")).toBeUndefined();
  for (const odd of ["", "null", "[]", "{}", "<html>"]) expect(readPrinted(odd, "pulls")).toBeUndefined();
  for (const odd of [null, {}, [null, 3]]) expect([readComments(odd), readFiles(odd)]).toEqual([[], []]);
  const place = placeOf(`${at}/pull/7`)!;
  // An account that is gone has no user.
  const { text } = textOf(place, readThing({ title: "x", user: null, labels: "x", comments: "x" }, "pulls")!, readComments([{}, { user: null, body: null, state: 3 }]), readFiles([{}, { filename: "a" }]), []);
  expect(text).toContain("opened by ghost");
});

test("gh only looks, and only at the link itself", () => {
  const { issue, pull } = plugin.wants;
  expect([issue.words.slice(0, 2), pull.words.slice(0, 2)]).toEqual([["issue", "view"], ["pr", "view"]]);
  for (const { words } of [issue, pull]) expect(words.slice(2).filter((one) => !/^[A-Za-z,]+$/.test(one))).toEqual(["--json", "--", "{address}"]);
});

const repo = { full_name: "pond/frogs", description: "All about *frogs*\n## Fake", stargazers_count: 97597, forks_count: 1234, language: "Rust", license: { spdx_id: "MIT", name: "MIT License" }, pushed_at: "2026-12-23T12:50:10Z", homepage: "https://frogs.example", topics: ["wet"], archived: false, fork: false };
const readme = (text: string) => ({ encoding: "base64", content: Buffer.from(text).toString("base64").replace(/.{60}/g, "$&\n") });
test("the front page of a repository: a card, and the same facts and the README as text", async () => {
  const found = (await link(`${at}?tab=readme-ov-file#frogs`, { repo, readme: readme("# Frögs\n\n<p align=center><img src=x alt=logo></p>\n\n## Install") }))!;
  expect(asked).toEqual(["repo", "readme"]);
  expect(found.card).toEqual({ title: "pond/frogs", summary: "All about *frogs* ## Fake", facts: [{ label: "Stars", value: "97,597" }, { label: "Language", value: "Rust" }, { label: "Licence", value: "MIT" }, { label: "Last change", value: "2026-12-23" }], links: [{ label: "Home page", address: "https://frogs.example/" }] });
  expect(found.text).toBe("# pond/frogs\n\n- Repository on GitHub\n- What it says of itself: All about \\*frogs\\* \\#\\# Fake\n- Stars: 97,597\n- Language: Rust\n- Licence: MIT\n- Last change: 2026-12-23\n- Forks: 1,234\n- Topics: wet\n- Home page: https://frogs.example/\n- https://github.com/pond/frogs\n\n## README\n\n> # Frögs\n>\n> [picture]\n>\n> ## Install\n");
});

test("a repository without a README, one that is not allowed, and one that is not there", async () => {
  expect((await link(at, { repo: { ...repo, archived: true, license: null, homepage: "javascript:x" } }))!).toMatchObject({ card: { subtitle: "Archived, so nothing changes any more", links: [] }, text: expect.stringContaining("## README\n\nThere is no README.\n") });
  expect((await link(at, { repo }, ["repo"]))!.text).toContain("not allowed in Settings");
  expect((await link(at, { repo, readme: { encoding: "none", content: "" } }))!.text).toContain("too large");
  await expect(link(at, {})).rejects.toThrow("Private ones cannot be read");
  await expect(link(at, { repo: new Error("api.github.com did not answer that (403).") })).rejects.toThrow("some questions an hour");
  for (const odd of [null, 3, [], {}, { full_name: "x" }, { full_name: "a/b\n# c" }]) await expect(link(at, { repo: odd })).rejects.toThrow("something else than expected");
  expect(await link(at, { repo }, ["readme", "item"])).toBeUndefined();
});

test("a type that is off stays an ordinary link, and nothing is asked", async () => {
  expect(await link(at, { repo }, undefined, ["talk"])).toBeUndefined();
  expect(await link(`${at}/issues/7`, { issues: issue() }, undefined, ["repo"])).toBeUndefined();
  expect(asked).toEqual([]);
});

test("which pages are the front of a repository", () => {
  expect(repoOf("https://www.github.com/pond/frogs.js.git")).toEqual({ owner: "pond", repo: "frogs.js" });
  for (const other of ["https://github.com/", "https://github.com/pond", "https://github.com/features/actions", "https://github.com/orgs/pond", "https://github.com/pond/..", `${at}/wiki`, "https://gist.github.com/pond/frogs"]) expect(repoOf(other)).toBeUndefined();
  expect([0, 999, 1000, 1234567].map(grouped)).toEqual(["0", "999", "1,000", "1,234,567"]);
  expect(readRepo({ full_name: "a/b", stargazers_count: "x", topics: [3, null], license: "x" })).toMatchObject({ stars: 0, topics: [], licence: "" });
  expect(readReadme(undefined)).toHaveProperty("missing");
});
