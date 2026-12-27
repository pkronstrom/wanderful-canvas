// @bun
// src/words.ts
var oneLine = (text) => text.replace(/\s+/g, " ").trim();
var plain = (text, most = 300) => oneLine(visible(text)).slice(0, most).replace(/([\\`*_[\]<>#|~])/g, "\\$1");
var visible = (text) => text.replace(/\r\n?|[\u2028\u2029\u0085\v\f]/g, `
`).replace(/[\u0000-\u0008\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "");
var APART = /<!--[\s\S]*?(?:-->|(?![\s\S]))|^[ \t>]*(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:^[ \t>]*\1[`~]*[ \t]*$|(?![\s\S]))|(?![\s\S]))|`[^`\n]+`/gm;
function clean(text) {
  const all = visible(text);
  let made = "", from = 0;
  for (const one of all.matchAll(APART)) {
    made += prose(all.slice(from, one.index)) + (one[0].startsWith("<!--") ? "" : one[0]);
    from = one.index + one[0].length;
  }
  return (made + prose(all.slice(from))).replace(/\n{3,}/g, `

`).trim();
}
var badge = (address) => /^https?:\/\/(?:[\w-]+\.)*(?:shields\.io|badgen\.net|badge\.fury\.io|codecov\.io|coveralls\.io|travis-ci\.(?:org|com)|percy\.io)\/|\/(?:badge|status)\.svg(?:[\s?#]|$)/i.test(address);
var prose = (text) => text.replace(/\[!\[[^\]\n]{0,300}\]\(([^)\n]{0,2000})\)\]\([^)\n]{0,2000}\)/g, (all, address) => badge(address) ? "" : all).replace(/!\[[^\]\n]{0,300}\]\(([^)\n]{0,2000})\)/g, (all, address) => badge(address) ? "" : all).replace(/<a\s[^<>]{0,500}?href="(https?:[^"\s<>]{1,2000})"[^<>]{0,500}>([^<>]{0,500})<\/a>/gi, "[$2]($1)").replace(/!\[([^\]\n]{0,300})\]\([^)\n]{0,2000}\)/g, (_, about) => picture(about)).replace(/<img\b[^<>]{0,3000}>/gi, (tag) => picture(/\balt="([^"]*)"/i.exec(tag)?.[1])).replace(/<br\s*\/?>/gi, `
`).replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]{0,3000})?\/?>/gi, "").replace(/<(?=[a-z/!?])(?!https?:)/gi, "\\<").replace(/([?&])((?:utm_\w+=[^\s&#)\]>"']*&?)+)/g, (_, sign, gone) => gone.endsWith("&") ? sign : "");
var picture = (about = "") => oneLine(about) ? `[picture: ${oneLine(about).replace(/[[\]]/g, "")}]` : "[picture]";
function quote(text, most, where) {
  const all = clean(text);
  if (!all)
    return "(Empty.)";
  const said = all.slice(0, most).split(`
`).map((line) => line ? `> ${line}` : ">").join(`
`);
  return all.length > most ? `${said}

(Cut here. ${all.length - most} more characters are at ${where})` : said;
}

// src/github.ts
function placeOf(address) {
  const { hostname, pathname, hash } = new URL(address);
  if (!/^(www\.)?github\.com$/.test(hostname))
    return;
  const [, owner, repo, kind, number] = /^\/([\w-]+)\/([\w.-]+)\/(issues|pull|discussions)\/(\d{1,10})(?:\/(?:files|changes|commits|checks))?\/?$/.exec(pathname) ?? [];
  if (!owner || !repo || !number || /^\.+$/.test(repo))
    return;
  const to = /^#(issuecomment-\d+|discussioncomment-\d+|pullrequestreview-\d+|discussion_r\d+)$/.exec(hash)?.[1];
  return { owner, repo, kind: kind === "pull" ? "pulls" : kind, number, ...to && { to } };
}
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var object = (value) => isObject(value) ? value : {};
var list = (value) => Array.isArray(value) ? value.filter(isObject) : [];
var words = (value) => typeof value === "string" ? value : "";
var count = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
var day = (value) => /^\d{4}-\d{2}-\d{2}/.exec(words(value))?.[0] ?? "";
var names = (value, field) => list(value).map((one) => oneLine(words(one[field]))).filter(Boolean);
var who = (value) => oneLine(words(object(value).login)) || "ghost";
var isBot = (value) => object(value).type === "Bot" || object(value).is_bot === true || /\[bot\]$/.test(words(object(value).login));
var role = (value) => /^(OWNER|MEMBER|COLLABORATOR)$/.test(words(value)) ? words(value).toLowerCase() : undefined;
var small = (value) => words(value).toLowerCase().replaceAll("_", " ");
var idIn = (address) => /#([\w-]+)$/.exec(words(address))?.[1] ?? "";
function readThing(raw, kind) {
  if (!isObject(raw) || !words(raw.title))
    return;
  const merged = day(raw.merged_at);
  return {
    title: words(raw.title),
    body: words(raw.body),
    by: who(raw.user),
    at: day(raw.created_at),
    state: merged ? "merged" : raw.draft === true && raw.state === "open" ? "draft" : [small(raw.state), small(raw.state_reason)].filter(Boolean).join(" as "),
    ended: merged || day(raw.closed_at),
    labels: names(raw.labels, "name"),
    assigned: names(raw.assignees, "login"),
    milestone: words(object(raw.milestone).title),
    category: words(object(raw.category).name),
    comments: count(raw.comments),
    answer: idIn(raw.answer_html_url) || undefined,
    isPull: kind === "issues" && isObject(raw.pull_request),
    ...kind === "pulls" && { pull: { from: words(object(raw.head).label), into: words(object(raw.base).ref), more: count(raw.additions), less: count(raw.deletions), files: count(raw.changed_files), mergedBy: merged && isObject(raw.merged_by) ? who(raw.merged_by) : "", notes: count(raw.review_comments) } }
  };
}
var readComments = (raw) => list(raw).map((one) => ({
  id: idIn(one.html_url),
  by: who(one.user),
  bot: isBot(one.user),
  role: role(one.author_association),
  at: words(one.submitted_at) || words(one.created_at),
  body: words(one.body),
  ...words(one.state) && { review: small(one.state) },
  ...words(one.path) && { file: words(one.path), line: count(one.line) || count(one.original_line) || undefined },
  ...count(one.parent_id) && { replyTo: `discussioncomment-${count(one.parent_id)}` }
}));
var readFiles = (raw) => list(raw).map((one) => ({ path: words(one.filename) || words(one.path), before: words(one.previous_filename) || undefined, more: count(one.additions), less: count(one.deletions) })).filter(({ path }) => path);
function readPrinted(printed, kind) {
  let raw;
  try {
    raw = JSON.parse(printed);
  } catch {}
  if (!isObject(raw) || !words(raw.title))
    return;
  const merged = day(raw.mergedAt);
  const said = (one) => ({ id: idIn(one.url), by: who(one.author), bot: isBot(one.author), role: role(one.authorAssociation), at: words(one.submittedAt) || words(one.createdAt), body: words(one.body), ...words(one.state) && { review: small(one.state) } });
  return {
    thing: {
      title: words(raw.title),
      body: words(raw.body),
      by: who(raw.author),
      at: day(raw.createdAt),
      state: raw.isDraft === true && raw.state === "OPEN" ? "draft" : [small(raw.state), small(raw.stateReason)].filter(Boolean).join(" as "),
      ended: merged || day(raw.closedAt),
      labels: names(raw.labels, "name"),
      assigned: names(raw.assignees, "login"),
      milestone: words(object(raw.milestone).title),
      category: "",
      isPull: false,
      comments: list(raw.comments).length,
      ...kind === "pulls" && { pull: { from: words(raw.headRefName), into: words(raw.baseRefName), more: count(raw.additions), less: count(raw.deletions), files: count(raw.changedFiles), mergedBy: merged && isObject(raw.mergedBy) ? who(raw.mergedBy) : "", notes: 0 } }
    },
    comments: [...list(raw.comments), ...list(raw.reviews)].map(said),
    files: readFiles(raw.files)
  };
}

// src/repo.ts
var NOT_PEOPLE = new Set("about account apps codespaces collections contact customer-stories dashboard enterprise events explore features issues join login logout marketplace new notifications orgs organizations pricing pulls readme resources search security sessions settings signup site solutions sponsors stars team topics trending users watching".split(" "));
function repoOf(address) {
  const { hostname, pathname } = new URL(address);
  if (!/^(www\.)?github\.com$/.test(hostname))
    return;
  const [, owner, name] = /^\/([\w-]+)\/([\w.-]+)\/?$/.exec(pathname) ?? [];
  const repo = name?.replace(/\.git$/, "");
  return owner && repo && !/^\.+$/.test(repo) && !NOT_PEOPLE.has(owner.toLowerCase()) ? { owner, repo } : undefined;
}
var words2 = (value) => typeof value === "string" ? oneLine(visible(value)) : "";
var count2 = (value) => typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
function readRepo(raw) {
  if (!isObject(raw) || !/^[\w-]+\/[\w.-]+$/.test(words2(raw.full_name)))
    return;
  const [licence] = list([raw.license]);
  const home = URL.parse(words2(raw.homepage));
  return {
    name: words2(raw.full_name),
    about: words2(raw.description),
    stars: count2(raw.stargazers_count),
    forks: count2(raw.forks_count),
    language: words2(raw.language),
    licence: licence ? words2(licence.spdx_id) === "NOASSERTION" ? "Other" : words2(licence.spdx_id) || words2(licence.name) : "",
    changed: day(raw.pushed_at),
    home: home && /^https?:$/.test(home.protocol) ? home.href : "",
    topics: Array.isArray(raw.topics) ? raw.topics.map(words2).filter(Boolean).slice(0, 20) : [],
    state: [raw.archived === true && "archived, so nothing changes any more", raw.fork === true && "a copy of another repository"].filter(Boolean).join(", ")
  };
}
function readReadme(raw) {
  if (!isObject(raw) || raw.encoding !== "base64" || typeof raw.content !== "string")
    return { missing: "The README is too large to be read here." };
  return { text: new TextDecoder().decode(Buffer.from(raw.content, "base64")) };
}
var grouped = (value) => String(value).replace(/\B(?=(\d{3})+$)/g, ",");
var MOST_README = 1e5;
function textOfRepo(repo, readme) {
  const { name, about, stars, forks, language, licence, changed, home, topics, state } = repo;
  const address = `https://github.com/${name}`;
  const facts = [
    { label: "Stars", value: grouped(stars) },
    { label: "Language", value: language },
    { label: "Licence", value: licence || "None named" },
    { label: "Last change", value: changed }
  ].filter(({ value }) => value);
  const lines = [
    `Repository on GitHub${state && `, ${state}`}`,
    about && `What it says of itself: ${plain(about, 1000)}`,
    ...facts.map(({ label, value }) => `${label}: ${plain(value, 100)}`),
    `Forks: ${grouped(forks)}`,
    topics.length && `Topics: ${topics.map((one) => plain(one, 60)).join(", ")}`,
    home && `Home page: ${home}`,
    address
  ].filter(Boolean);
  const words3 = "missing" in readme ? readme.missing : quote(readme.text, MOST_README, address);
  return {
    title: name,
    text: `${[`# ${plain(name)}`, lines.map((one) => `- ${one}`).join(`
`), "## README", words3].join(`

`)}
`,
    card: { title: name, ...state && { subtitle: state[0].toUpperCase() + state.slice(1) }, summary: about, facts, links: home ? [{ label: "Home page", address: home }] : [] }
  };
}

// src/text.ts
var MOST = { body: 20000, comment: 8000, files: 300, names: 15, all: 800000 };
var KINDS = { issues: "Issue", pulls: "Pull request", discussions: "Discussion" };
var PAGES = { issues: "issues", pulls: "pull", discussions: "discussions" };
var addressOf = ({ owner, repo, kind, number }) => `https://github.com/${owner}/${repo}/${PAGES[kind]}/${number}`;
var some = (names2) => [...names2.slice(0, MOST.names).map((one) => plain(one, 60)), ...names2.length > MOST.names ? [`${names2.length - MOST.names} more`] : []].join(", ");
var person = ({ by, role: role2 }) => `${plain(by, 60)}${role2 ? ` (${role2})` : ""}`;
var isEmpty = ({ review, body }) => !!review && !body.trim();
function inOrder(comments) {
  const byTime = comments.toSorted((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
  const known = new Set(byTime.map(({ id }) => id));
  const isReply = ({ id, replyTo }) => !!replyTo && replyTo !== id && known.has(replyTo);
  const replies = Map.groupBy(byTime.filter(isReply), ({ replyTo }) => replyTo);
  return byTime.filter((one) => !isReply(one)).flatMap((one) => [one, ...replies.get(one.id) ?? []]);
}
function verdicts(comments) {
  const last = new Map;
  for (const { by, review } of comments)
    if (review && /^(approved|changes requested|dismissed)$/.test(review))
      last.set(by, review);
  const those = (review) => [...last].flatMap(([by, said]) => said === review ? [by] : []);
  return [["Approved by", those("approved")], ["Changes requested by", those("changes requested")]].flatMap(([label, names2]) => names2.length ? [`${label} ${some(names2)}`] : []);
}
function textOf(place, thing, all, files, missing) {
  const address = addressOf(place);
  const { pull } = thing;
  const bots = all.filter(({ bot, id, body }) => bot && body.trim() && id !== place.to);
  const people = all.filter((one) => !one.bot || one.id === place.to);
  const talk = inOrder(people.filter((one) => !one.file && !isEmpty(one)));
  const notes = people.filter(({ file }) => file);
  const headings = new Map;
  const parts = [];
  let size = 0, tooMuch = 0;
  const say = (one) => {
    const said = quote(one.body, MOST.comment, one.id ? `${address}#${one.id}` : address);
    if ((size += said.length) <= MOST.all)
      return said;
    tooMuch++;
    return `(Left out, because all of it together is too long. It is at ${one.id ? `${address}#${one.id}` : address})`;
  };
  talk.forEach((one, at) => {
    const reply = one.replyTo && headings.has(one.replyTo) ? `, reply to ${/^\w+ \d+/.exec(headings.get(one.replyTo))[0]}` : "";
    const heading = `${one.review ? "Review" : "Comment"} ${at + 1} by ${person(one)}, ${day(one.at)}${one.review && one.review !== "commented" ? `, ${plain(one.review, 40)}` : ""}${reply}${thing.answer && one.id === thing.answer ? ", chosen as the answer" : ""}`;
    if (one.id)
      headings.set(one.id, heading);
    parts.push(`## ${heading}`, say(one));
  });
  for (const [file, those] of Map.groupBy(notes, ({ file: file2 }) => file2)) {
    const heading = `Notes on the code in ${plain(file)}`;
    parts.push(`## ${heading}`);
    for (const one of those.toSorted((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0)) {
      if (one.id)
        headings.set(one.id, heading);
      parts.push(`${person(one)}, ${day(one.at)}${one.line ? `, line ${one.line}` : ""}:`, say(one));
    }
  }
  const to = place.to && headings.get(place.to);
  const left = [...missing, ...tooMuch ? [`the words of ${tooMuch} comments, because all of it together is too long`] : [], ...bots.length ? [`${bots.length} ${bots.length === 1 ? "comment" : "comments"} by programs (${some([...new Set(bots.map(({ by }) => by))])})`] : [], ...files.length ? ["the changed lines themselves"] : []];
  const facts = [
    [KINDS[place.kind], plain(thing.state, 60), `opened by ${plain(thing.by, 60)} on ${thing.at}`, thing.ended && `${thing.state === "merged" ? "merged" : "closed"} on ${thing.ended}${pull?.mergedBy ? ` by ${plain(pull.mergedBy, 60)}` : ""}`].filter(Boolean).join(" \xB7 "),
    pull && `${pull.files} ${pull.files === 1 ? "file" : "files"} changed, +${pull.more} -${pull.less} \xB7 from ${plain(pull.from, 100)} into ${plain(pull.into, 100)}`,
    ...verdicts(people),
    thing.category && `Category: ${plain(thing.category, 60)}`,
    thing.labels.length && `Labels: ${some(thing.labels)}`,
    thing.assigned.length && `Assigned to: ${some(thing.assigned)}`,
    thing.milestone && `Milestone: ${plain(thing.milestone, 60)}`,
    `Comments: ${thing.comments ?? talk.length}${thing.answer ? `. The answer: ${headings.get(thing.answer) ?? "not among those here"}` : ""}`,
    address,
    place.to && (to ? `The link leads to: ${to}` : "The link leads to a comment that is not here."),
    left.length && `Left out: ${left.join("; ")}.`
  ].filter(Boolean);
  const listed = files.slice(0, MOST.files).map(({ path, before, more, less }) => `- ${plain(path)} +${more} -${less}${before ? ` (was ${plain(before)})` : ""}`);
  const total = Math.max(pull?.files ?? 0, files.length);
  if (listed.length && total > listed.length)
    listed.push(`- (${total - listed.length} more files are not listed.)`);
  const title = oneLine(thing.title).slice(0, 300);
  const name = `${place.owner}/${place.repo}#${place.number}`;
  return {
    title: `${title} (${name})`,
    text: `${[`# ${plain(title)} (${plain(name)})`, facts.join(`
`), "## Description", thing.body.trim() ? quote(thing.body, MOST.body, address) : "(There is none.)", ...listed.length ? ["## Files changed", listed.join(`
`)] : [], ...parts].join(`

`)}
`
  };
}

// src/read.ts
var EACH = 100;
var MOST_PAGES = 5;
function pagesOf(count3) {
  const last = Math.ceil(count3 / EACH);
  return last <= MOST_PAGES ? Array.from({ length: last }, (_, at) => at + 1) : [1, 2, last - 2, last - 1, last];
}
async function fromWeb({ ask, may }, place) {
  const { owner, repo, number } = place;
  const get = async (what, values) => {
    const answer = await ask(what, { owner, repo, number, ...values });
    if (!("json" in answer))
      throw new Error("GitHub sent something else than expected.");
    return answer.json;
  };
  let thing = readThing(await get("item", { kind: place.kind }), place.kind);
  if (thing?.isPull) {
    place = { ...place, kind: "pulls" };
    thing = readThing(await get("item", { kind: place.kind }), place.kind);
  }
  if (!thing)
    throw new Error("GitHub sent something else than expected.");
  const missing = [];
  const part = async (name, kind, part2, count3, most = MOST_PAGES) => {
    if (!count3)
      return [];
    if (!may.includes("parts"))
      return missing.push(`${name}, which are not allowed in Settings`), [];
    const pages = pagesOf(count3).slice(0, most);
    const found = [];
    let failed = 0;
    for (const page of pages) {
      try {
        const got = await get("parts", { kind, part: part2, page: String(page) });
        if (Array.isArray(got))
          found.push(...got);
        else
          failed++;
      } catch {
        failed++;
      }
    }
    const last = Math.ceil(count3 / EACH);
    if (failed)
      missing.push(`some of ${name}, which GitHub did not give`);
    if (last > pages.length)
      missing.push(`about ${(last - pages.length) * EACH} of ${name} ${most < MOST_PAGES ? "at the end" : "in the middle"}`);
    return found;
  };
  const { pull } = thing;
  const comments = readComments(await part("the comments", place.kind === "pulls" ? "issues" : place.kind, "comments", thing.comments ?? 0));
  let files = [];
  if (pull) {
    const reviews = readComments(await part("the reviews", "pulls", "reviews", 1));
    if (reviews.length >= EACH)
      missing.push(`reviews after the first ${EACH}`);
    comments.push(...reviews, ...readComments(await part("the notes on the code", "pulls", "comments", pull.notes)));
    files = readFiles(await part("the names of the changed files", "pulls", "files", pull.files, 3));
  }
  return textOf(place, thing, comments, files, missing);
}
async function fromProgram({ ask }, place) {
  const answer = await ask(place.kind === "pulls" ? "pull" : "issue");
  const got = "printed" in answer ? readPrinted(answer.printed, place.kind) : undefined;
  if (!got)
    throw new Error("gh could not read this. You may not have access to it, or gh may be too old.");
  return textOf(place, got.thing, got.comments, got.files, place.kind === "pulls" ? ["notes on single lines of code, which gh does not give"] : []);
}
async function fromRepo({ ask }, may, where) {
  const get = async (what) => {
    const answer = await ask(what, where);
    return "json" in answer ? answer.json : undefined;
  };
  let raw;
  try {
    raw = await get("repo");
  } catch (error) {
    const why = error instanceof Error ? error.message : "It did not work.";
    if (/\((404|410)\)/.test(why))
      throw new Error("GitHub has no such repository for everyone. Private ones cannot be read.");
    throw new Error(/\((403|429)\)/.test(why) ? "GitHub answers only some questions an hour without a sign-in. Try again later." : why);
  }
  const repo = readRepo(raw);
  if (!repo)
    throw new Error("GitHub sent something else than expected.");
  if (!may.includes("readme"))
    return textOfRepo(repo, { missing: "The README was not looked for, because that is not allowed in Settings." });
  const readme = await get("readme").then(readReadme, (error) => ({ missing: /\(404\)/.test(String(error)) ? "There is no README." : "The README could not be fetched." }));
  return textOfRepo(repo, readme);
}
var read = async (link) => {
  const { may, types = [] } = link;
  const repo = repoOf(link.address);
  if (repo)
    return types.includes("repo") && may.includes("repo") ? fromRepo(link, may, repo) : undefined;
  const place = placeOf(link.address);
  if (!place || !types.includes("talk"))
    return;
  const program = place.kind !== "discussions" && link.may.includes(place.kind === "pulls" ? "pull" : "issue");
  if (!link.may.includes("item"))
    return program ? fromProgram(link, place) : undefined;
  let problem;
  try {
    return await fromWeb(link, place);
  } catch (error) {
    problem = error;
  }
  const why = problem instanceof Error ? problem.message : "It did not work.";
  const hidden = /\((404|410)\)/.test(why);
  if (program) {
    try {
      return await fromProgram(link, place);
    } catch (error) {
      if (hidden)
        throw new Error("GitHub has no such page for everyone, and gh could not read it either. It may be gone, or gh is not signed in to an account that may see it.");
      throw error;
    }
  }
  if (hidden)
    throw new Error(`GitHub has no such page for everyone. ${place.kind === "discussions" ? "Private discussions cannot be read." : "If it is private, install GitHub's program gh and sign in to it."}`);
  if (/\((403|429)\)/.test(why))
    throw new Error(`GitHub answers only some questions an hour without a sign-in. Try again later${place.kind === "discussions" ? "." : ", or install GitHub's program gh and sign in to it."}`);
  throw new Error(why);
};
var read_default = read;
export {
  pagesOf,
  read_default as default
};
