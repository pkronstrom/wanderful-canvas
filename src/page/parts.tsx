import DOMPurify from "dompurify";
import { Marked, marked } from "marked";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useCommands, useViewing } from "./commands.ts";
import { type AlwaysOffer, BY_CHAT, BY_RULE, type Part } from "../shared.ts";
import { Answered, AskUser, type Reply } from "./question.tsx";
import { linksOf } from "../note-links.ts";
import { meant, useLinked } from "./refs.ts";
import { DRAWN, dropPictures, type Pictures, showPictures } from "./pictures.ts";

const ICONS = {
  cog: "M12.3 8a4.300 4.300 0 1 1-8.600 0 4.300 4.300 0 0 1 8.600 0M9.700 8a1.700 1.700 0 1 1-3.400 0 1.700 1.700 0 0 1 3.400 0M8 3.700V1.700M8 14.300v-2M12.300 8h2M1.700 8h2M11.040 4.960l1.420-1.420M3.540 12.460l1.420-1.420M11.040 11.040l1.420 1.420M3.540 3.540l1.420 1.420",
  search: "M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M10 10l3.500 3.500",
  chev: "m6 3.5 4.5 4.5L6 12.5",
  send: "M8 13V3M4 7l4-4 4 4",
  stop: "M4.5 4.5h7v7h-7z",
  folder: "M2 4h4.5L8 6h6v7H2z",
  check: "m3.5 8.5 3 3 6-7",
  paint: "M8 2C8 2 4 6.500 4 9.500a4 4 0 0 0 8 0C12 6.500 8 2 8 2z",
  close: "m4 4 8 8M12 4l-8 8",
  chat: "M3 3.5h10v7H7.5L4.5 13v-2.5H3z",
  /** An agent at work: a spark, not the bubble that opens the question field. */
  agent: "M7 2.500c.5 3.300 1.700 4.500 5 5-3.300.5-4.500 1.700-5 5-.5-3.300-1.700-4.500-5-5 3.300-.5 4.500-1.700 5-5M12.500 11v3M11 12.500h3",
  md: "M1.500 3.500h13v9h-13zM4 10V6l2 2.300L8 6v4M11.500 6v4M10 8.500l1.500 1.500L13 8.500",
  branch: "M4 5.1v5.8M12 7.6c0 2.5-8 .5-8 3.3M5.6 3.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0M5.6 12.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0M13.6 6a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0",
  full: "M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9",
  trash: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5M7 7v3.500M9 7v3.500",
  plus: "M8 3v10M3 8h10",
  edit: "m3 13 .8-3L11 2.8 13.200 5 6 12.200z",
  tidy: "M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z",
  pin: "M8 10v4M5 2.500h6M6 2.500l-.3 4.500L4 8.500V10h8V8.500L10.300 7 10 2.500",
  view: "M1.500 8C2.500 5.500 5 3.500 8 3.500s5.500 2 6.500 4.500c-1 2.500-3.500 4.500-6.500 4.500S2.500 10.500 1.500 8M10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  /** Only what is in the boxes: a page of words without its frame. */
  bare: "M2.500 5V2.500H5M11 2.500h2.500V5M13.500 11v2.500H11M5 13.500H2.500V11M5.500 6.500h5M5.500 9.500h3",
  toFront: "M2.500 2.500h7v7h-7zM12 6.500h1.500v7h-7V12",
  toBack: "M6.500 6.500h7v7h-7zM4 9.500H2.500v-7h7V4",
  lock: "M4 7.500h8v6H4zM5.500 7.500V5a2.500 2.500 0 0 1 5 0v2.500",
  unlock: "M4 7.500h8v6H4zM5.500 7.500V5a2.500 2.500 0 0 1 4.800-1",
  hidden: "M2 2l12 12M4 4.600C2.800 5.500 2 6.700 1.500 8c1 2.500 3.500 4.500 6.500 4.500 1.200 0 2.300-.3 3.300-.8M6.500 3.700C7 3.550 7.500 3.500 8 3.500c3 0 5.500 2 6.500 4.500-.3.8-.8 1.600-1.400 2.200",
  frame: "M4.500 1.500v13M11.500 1.500v13M1.500 4.500h13M1.500 11.500h13",
  column: "M4 2h8v12H4zM6 5h4M6 8h4M6 11h4",
  note: "M3 2.5h10v11H3zM5.500 6h5M5.500 8.500h5M5.500 11h3",
  ref: "M9 2.500h4.500V7M13.500 2.500 7.500 8.500M11.500 9.500v4h-9v-9h4",
  link: "M6.500 9.500l3-3M7 4.500l1.500-1.500a2.500 2.500 0 0 1 3.500 3.500l-1.500 1.500M9 11.500 7.500 13A2.500 2.500 0 0 1 4 9.500l1.500-1.500",
  image: "M2.500 3h11v10h-11zM2.500 11l3-3 2.500 2.500 2-2 3.500 3M10.500 6h.01",
  file: "M4 2h5l3 3v9H4zM9 2v3h3",
  play: "M5 3.500v9l7-4.500z",
  out: "M8 10V2.500M5 5.500l3-3 3 3M3 9v4.500h10V9",
  save: "M8 2.500V10M5 7l3 3 3-3M3 9.500v4h10v-4",
  page: "M2 3h12v10H2zM2 6h12M6.500 6v7",
  sketch: "M2.500 13.500c2-4 3-6 4.500-6s-.5 4 1.500 4 1.500-2.500 3-2.500M10 5l3-3 1.500 1.500-3 3L9.500 7z",
  finger: "M6 9.500V3.300a1.100 1.100 0 0 1 2.200 0V7.500l3.300.7c.9.2 1.500.9 1.400 1.800l-.4 3.500H7.200L4 10.300c-.8-.9.3-2 1.200-1.300z",
  eraser: "m6 13-3.500-3.500L9 3l4.500 4.500L8 13zM6 13h7.500M5.800 6.200l4.500 4.500",
  mark: "m4 10 .6-2.600L10.500 1.500l2 2-5.900 5.900zM3 13.500h10",
  pointer: "M4 2.500 12.500 8l-3.800.8L6.700 12.500z",
  line: "M3 13 13 3",
  arrow: "M3 13 13 3M7 3h6v6",
  rect: "M2.500 3.500h11v9h-11z",
  ellipse: "M14 8c0 2.500-2.700 4.500-6 4.500S2 10.500 2 8s2.700-4.500 6-4.500S14 5.500 14 8",
  text: "M3.500 5V3h9v2M8 3v10M6 13h4",
  copy: "M6 6h7.500v7.500H6zM10 6V2.500H2.500V10H6",
  clip: "m12.500 7.500-5 5a2.800 2.800 0 0 1-4-4l5.500-5.500a1.900 1.900 0 0 1 2.700 2.700l-5.400 5.400a.9.9 0 0 1-1.300-1.300l4.700-4.700",
  back: "M13 8H3M7 4 3 8l4 4",
  more: "M3.500 8h.01M8 8h.01M12.500 8h.01",
  undo: "M3 8a5 5 0 1 0 1.500-3.500L3 6M3 2.500V6h3.500",
};
export type IconName = keyof typeof ICONS;
/** One of ours, or the path that a plugin brings. */
export type AnyIcon = IconName | { path: string };
export const Icon = ({ name }: { name: AnyIcon }) => (
  <svg className="i" viewBox="0 0 16 16" aria-hidden="true"><path d={typeof name === "string" ? ICONS[name] : name.path} /></svg>
);

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName !== "A") return;
  node.setAttribute("target", "_blank");
  node.setAttribute("rel", "noopener noreferrer");
});

/** A passage a branch is about, and that branch. */
export type Mark = { conversation: string; name: string; quote: string };

/** Turns each quoted passage into a link to its branch. Spaces and line breaks may differ from how it was selected. */
function withMarks(html: string, marks: Mark[]): string {
  const page = document.createElement("template");
  page.innerHTML = html;
  for (const mark of marks) {
    const walker = document.createTreeWalker(page.content, NodeFilter.SHOW_TEXT);
    const letters: { node: Text; at: number }[] = [];
    let plain = "";
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null)
      for (let at = 0; at < node.data.length; at++)
        if (/\S/.test(node.data[at]!)) {
          plain += node.data[at];
          letters.push({ node, at });
        }
    const quote = mark.quote.replace(/\s+/g, "");
    const start = quote ? plain.indexOf(quote) : -1;
    if (start < 0) continue;
    const spans = new Map<Text, [number, number]>();
    for (const { node, at } of letters.slice(start, start + quote.length)) spans.set(node, [spans.get(node)?.[0] ?? at, at + 1]);
    for (const [node, [from, to]] of spans) {
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, to);
      const link = document.createElement("mark");
      link.dataset.goto = mark.conversation;
      // A link inside the passage keeps working as that link.
      if (!node.parentElement?.closest("a")) {
        link.tabIndex = 0;
        link.setAttribute("role", "link");
        link.title = `Go to the branch “${mark.name}”`;
      }
      range.surroundContents(link);
    }
  }
  return page.innerHTML;
}

/** Notes also have links to other boxes, `[[Name]]`. Answers do not: there these are just brackets. */
const notes = new Marked(DRAWN, { extensions: [{
  name: "wiki", level: "inline",
  start: (src) => src.search(/!?\[\[/),
  tokenizer: (src) => {
    const raw = /^!?\[\[[^[\]\n]*\]\]/.exec(src)?.[0];
    return raw ? { type: "wiki", raw, link: linksOf(raw)[0] } : undefined;
  },
  renderer: ({ raw, link }) => (link ? `<span data-wiki="${escaped(link.name)}" role="link" tabindex="0">${escaped(link.says)}</span>` : escaped(raw)),
}] });
const escaped = (text: string) => text.replace(/[&<>"]/g, (one) => `&#${one.charCodeAt(0)};`);
/** The same in answers, where only what is really there becomes a link. The rest, such as code, stays as it was written. */
const answers = new Marked(DRAWN, { extensions: [{
  name: "box", level: "inline",
  start: (src) => src.search(/\[\[/),
  tokenizer: (src) => {
    const raw = /^\[\[[^[\]\n]*\]\]/.exec(src)?.[0];
    return raw && linksOf(raw)[0] ? { type: "box", raw } : undefined;
  },
  renderer: ({ raw }) => `<span data-wiki="${escaped(raw)}">${escaped(raw)}</span>`,
}] });
function withBoxes(html: string, names: Names): string {
  const page = document.createElement("template");
  page.innerHTML = html;
  for (const one of page.content.querySelectorAll<HTMLElement>("[data-wiki]")) {
    const link = linksOf(one.dataset.wiki!)[0];
    const to = link && names(link.name);
    if (!to) { one.replaceWith(one.textContent!); continue; }
    delete one.dataset.wiki;
    Object.assign(one.dataset, { box: to.id });
    one.textContent = link.as?.trim() || to.title;
    for (const [name, value] of [["role", "link"], ["tabindex", "0"], ["title", `Go to “${to.title}”`]] as const) one.setAttribute(name, value);
  }
  page.content.normalize();
  return page.innerHTML;
}
type Names = (words: string) => { id: string; title: string } | undefined;
/** Marks the links that lead to nothing yet. */
function withNew(html: string, known: (name: string) => boolean): string {
  const page = document.createElement("template");
  page.innerHTML = html;
  for (const link of page.content.querySelectorAll<HTMLElement>("[data-wiki]")) {
    link.draggable = known(link.dataset.wiki!);
    if (!link.draggable) link.dataset.new = "", (link.title = "There is no box with this name yet");
  }
  return page.innerHTML;
}

const NO_MARKS: Mark[] = [];
/** `breaks`: a new line in the text is a new line on the page, as in a note. `known`: it is a note, and this says which names its links can lead to. `names`: it is an answer, and this finds the boxes that it links to. */
export const Markdown = memo(({ text, marks = NO_MARKS, breaks = false, known, names }: { text: string; marks?: Mark[]; breaks?: boolean; known?: (name: string) => boolean; names?: Names }) => {
  const act = useCommands();
  const html = useMemo(() => {
    const clean = DOMPurify.sanitize(known || names ? (known ? notes : answers).parse(text, { async: false, gfm: true, breaks }) : marked.parse(text, { async: false, gfm: true, breaks }), { FORBID_TAGS: ["style", "form", "input", "button", "svg", "math", "img", "video", "audio", "picture"], FORBID_ATTR: ["style", "id", "class"], ALLOW_DATA_ATTR: false, ADD_ATTR: ["data-picture", "data-name", "data-check", "data-wiki"] });
    const linked = known && clean.includes("data-wiki") ? withNew(clean, known) : names ? withBoxes(clean, names) : clean;
    return marks.length ? withMarks(linked, marks) : linked;
  }, [text, marks, breaks, known, names]);
  const root = useRef<HTMLDivElement>(null);
  const own = useRef<Pictures>(new Map());
  useLayoutEffect(() => showPictures(root.current!, own.current), [html]);
  useEffect(() => () => dropPictures(own.current), []);
  const follow = names && ((event: { target: EventTarget; preventDefault(): void }) => {
    const box = (event.target as Element).closest<HTMLElement>("[data-box]")?.dataset.box;
    if (box) event.preventDefault(), act.showAt(box);
  });
  return <div className="ans" ref={root} onClick={follow} onKeyDown={follow && ((event) => event.key === "Enter" && follow(event))} dangerouslySetInnerHTML={{ __html: html }} />;
});

type Tool = Extract<Part, { type: "tool" }>;
export type Decide = (tool: Tool, allow: boolean, forConversation: boolean, always?: AlwaysOffer["id"]) => void;

const VERBS: Record<string, string> = { bash: "Run", read: "Read", find: "Find", grep: "Search", web_search: "Search the web:", ask_user: "Ask you:", canvas: "Look at", canvas_open: "Read", skill: "Read the skill", canvas_new: "New canvas:", canvas_put: "Put on the canvas", canvas_remove: "Take off the canvas", canvas_move: "Move", canvas_group: "Group:", canvas_place: "Place:", canvas_colour: "Colour:", canvas_badge: "Mark with", canvas_show: "Show you:", canvas_line: "Lines:", canvas_mark: "Mark in", tool_search: "Look for tools", write: "Write", edit: "Edit" };
/** A tool of a connected server is called by both names. */
const verbOf = (name: string) => VERBS[name] ?? name.replace(/^mcp__(.+?)__/, "$1: ");
const STATES: Record<Tool["state"], string> = {
  waiting: "Waiting", running: "Working", done: "Done", failed: "Failed", refused: "Not done", interrupted: "Cut off", stopped: "Stopped",
};

export function ToolCall({ tool, decide, reply, busy }: { tool: Tool; decide: Decide; reply: Reply; busy: boolean }) {
  const act = useCommands();
  const viewing = useViewing();
  const [choosing, setChoosing] = useState(false);
  const { box } = tool;
  const label = <><b>{verbOf(tool.name)}</b> {box ? <><button className="lk" title="Show it on the canvas" onClick={(event) => { event.preventDefault(); act.select(box.id); }}>{box.title}</button>{tool.name === "canvas_open" && tool.subject.includes(" · ") && <span>{tool.subject.slice(tool.subject.indexOf(" · "))}</span>}</> : <code>{tool.subject.split("\n")[0]}</code>}</>;
  if (tool.question?.key) return <AskUser id={`${tool.question.action}:${tool.id}`} question={tool.question} send={(answer) => reply(tool, answer)} />;
  if (tool.question?.answer !== undefined) return <Answered question={tool.question} />;
  if (tool.ask)
    return (
      <section className="askbox" aria-label={tool.ask.reason}>
        <h3>{tool.ask.reason}</h3>
        {tool.ask.why && <p>Why you are asked: {tool.ask.why}</p>}
        <pre>{tool.subject}</pre>
        {tool.ask.about && <p>{tool.ask.about}</p>}
        {tool.ask.target && <p>This is a link. It leads to <code>{tool.ask.target}</code></p>}
        <Change change={tool.change} />
        <div className="acts">
          <button className="chip pri" disabled={busy} onClick={() => decide(tool, true, false)}>Allow once</button>
          {tool.ask.canAllowAll && !viewing && (
            <button className="chip" disabled={busy} onClick={() => decide(tool, true, true)}>Allow file changes in this conversation</button>
          )}
          {tool.ask.always && !viewing && <button className="chip" disabled={busy} aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>Always allow…</button>}
          <button className="chip" disabled={busy} onClick={() => decide(tool, false, false)}>Refuse</button>
        </div>
        {tool.ask.always && !viewing && choosing && <Always offers={tool.ask.always} busy={busy} pick={(id) => decide(tool, true, false, id)} />}
      </section>
    );
  const byUser = tool.auto === BY_RULE || tool.auto === BY_CHAT;
  const state = <span className={`ts ${tool.state}`}>{tool.state === "running" && <i className="spin" />}{tool.note ?? `${byUser ? (tool.auto === BY_RULE ? "Always allowed · " : "") : tool.auto ? "Auto · " : ""}${STATES[tool.state]}`}{tool.hears && !viewing && <button className="lk" title="The agent then goes on without the text" onClick={() => act.stopHearing(tool.hears!)}>Stop</button>}</span>;
  const auto = tool.auto && <p className="auto">{byUser ? tool.auto : `Allowed by Auto: ${tool.auto}`}</p>;
  if (!tool.output && !tool.change && !tool.subject.includes("\n")) return <div className="tool"><div className="tl">{label}{state}</div>{auto}</div>;
  return (
    <details className="tool">
      <summary className="tl"><Icon name="chev" />{label}{state}</summary>
      {tool.subject.includes("\n") && <pre>{tool.subject}</pre>}
      <Change change={tool.change} />
      {tool.output && <pre>{tool.output}</pre>}
      {auto}
    </details>
  );
}

/** What "Always allow" can cover. The server worked these out, and gets back only which one was taken. */
export const Always = ({ offers, busy, pick }: { offers: AlwaysOffer[]; busy: boolean; pick(id: AlwaysOffer["id"]): void }) => (
  <div className="always" role="group" aria-label="Always allow">
    <p>{offers.some(({ id }) => id === "here") ? "It then runs without a question, whatever the agent gives it. You can take back what you allow for the project in Settings, under Commands. When the tool changes, you are asked again." : "It then runs without a question in this project, in every conversation, and can change files only in the project folder, among temporary files and in the caches of build tools. You can take it back in Settings, under Commands. Options after it that are not known to be harmless still ask."}</p>
    {offers.map((offer) => (
      <button className="chip" key={offer.id} disabled={busy} onClick={() => pick(offer.id)}><span>{offer.says}</span>{offer.covers.map((one, at) => <code key={at}>{one}</code>)}</button>
    ))}
  </div>
);

const Change = ({ change }: { change: Tool["change"] }) => (
  <>{change?.map((item, index) => (
    <div className="diff" key={index}>
      {item.before !== undefined && <pre className="old" aria-label="Before">{item.before}</pre>}
      <pre className="new" aria-label="After">{item.after || "(empty)"}</pre>
    </div>
  ))}</>
);

/** What the agent did between two texts, as one line. What waits for the user, or was cut off, is never folded away. */
function Steps({ parts, children }: { parts: Exclude<Part, { type: "text" }>[]; children: ReactNode }) {
  const tools = parts.filter((part) => part.type === "tool");
  const files = new Set(tools.filter((tool) => tool.change && tool.state === "done").map((tool) => tool.subject)).size;
  const failed = tools.filter((tool) => tool.state === "failed").length;
  const now = tools.findLast((tool) => tool.state === "running");
  const count = [tools.length ? `${tools.length} ${tools.length === 1 ? "step" : "steps"}` : "Thinking", files && `${files} ${files === 1 ? "file" : "files"} changed`, failed && `${failed} failed`].filter(Boolean).join(" · ");
  return (
    <details className="tool steps">
      <summary className="tl"><Icon name="chev" /><span>{count}</span>{now && <code>{verbOf(now.name)} {now.subject.split("\n")[0]}</code>}</summary>
      {children}
    </details>
  );
}

/** Thinking often starts with a headline of its own, which then is the line. */
function Thought({ text }: { text: string }) {
  const [, headline, rest] = text.trim().match(/^\*\*([^*\n]{1,120})\*\*\s*([^]*)$/) ?? [undefined, undefined, text];
  if (headline && !rest) return <p className="tl">{headline}</p>;
  return <details className="tool"><summary className="tl"><Icon name="chev" />{headline ?? "Thinking"}</summary><Markdown text={rest!} /></details>;
}

export const Parts = ({ parts, marks, ...rest }: { parts: Part[]; marks?: Mark[]; decide: Decide; reply: Reply; busy: boolean }) => {
  const linked = useLinked();
  const names = useCallback((words: string) => meant(words, linked), [linked]);
  const shown: ReactNode[] = [];
  let quiet: { part: Exclude<Part, { type: "text" }>; view: ReactNode }[] = [];
  const flush = (key: number) => {
    // One of them says more by itself than "1 step" would.
    if (quiet.length === 1) shown.push(quiet[0]!.view);
    else if (quiet.length) shown.push(<Steps key={`steps ${key}`} parts={quiet.map((one) => one.part)}>{quiet.map((one) => one.view)}</Steps>);
    quiet = [];
  };
  let first = 0;
  parts.forEach((part, index) => {
    if (part.type === "text") {
      flush(first);
      shown.push(<Markdown key={index} text={part.text} marks={marks} names={part.text.includes("[[") ? names : undefined} />);
    } else if (part.type === "thinking") {
      if (!quiet.length) first = index;
      quiet.push({ part, view: <Thought key={index} text={part.text} /> });
    } else {
      const view = <ToolCall key={part.id} tool={part} {...rest} />;
      if (part.ask || part.question || part.note || part.state === "waiting" || part.state === "interrupted") {
        flush(first);
        shown.push(view);
      } else {
        if (!quiet.length) first = index;
        quiet.push({ part, view });
      }
    }
  });
  flush(first);
  return <>{shown}</>;
};

/** A list in Settings behind its title. `says`: what is in it, in a few words. `needs`: something in it waits for the user, so it opens by itself, and does not close when that is done. */
export function Fold({ title, says, needs = false, children }: { title: string; says?: string; needs?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState<boolean>();
  useEffect(() => { if (needs) setOpen((now) => now ?? true); }, [needs]);
  return (
    <details className="fold" open={open ?? needs}>
      <summary onClick={(event) => { event.preventDefault(); setOpen(!(open ?? needs)); }}><Icon name="chev" /><h3>{title}</h3><small>{says}</small></summary>
      {children}
    </details>
  );
}

/**
 * One thing in Settings in few words. Its name opens the rest, when there is more. `state`: how it stands. `first`: open from the start. `go`: the name leads somewhere
 * else instead, and `id` is that of its button. */
export function Row({ name, about, state, control, question, error, first = false, go, id, children }: { name: string; about?: string; state?: ReactNode; control?: ReactNode; question?: ReactNode; error?: string; first?: boolean; go?: () => void; id?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(first);
  return (
    <section aria-label={name}>
      <div className="plug">
        <div>
          {go ? <button className="name" id={id} onClick={go}><Icon name="chev" /><b>{name}</b></button> : children ? <button className="name" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chev" /><b>{name}</b></button> : <b className="name">{name}</b>}{state && <span className="state">{state}</span>}
          {about && <small className={open ? undefined : "short"}>{about}</small>}
        </div>
        {control}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {question}
      {open && children && <div className="rest">{children}</div>}
    </section>
  );
}

export const BackButton = ({ close }: { close: () => void }) => <button className="chip bk" onClick={close} aria-label="Back to canvas" title="Back to canvas (Escape)"><Icon name="close" /><span>Back to canvas</span></button>;
