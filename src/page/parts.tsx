import DOMPurify from "dompurify";
import { marked } from "marked";
import { memo, useMemo } from "react";
import type { Part } from "../shared.ts";

const ICONS = {
  chev: "m6 3.5 4.5 4.5L6 12.5",
  send: "M8 13V3M4 7l4-4 4 4",
  stop: "M4.5 4.5h7v7h-7z",
  folder: "M2 4h4.5L8 6h6v7H2z",
  close: "m4 4 8 8M12 4l-8 8",
};
export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="i" viewBox="0 0 16 16" aria-hidden="true"><path d={ICONS[name]} /></svg>
);

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName !== "A") return;
  node.setAttribute("target", "_blank");
  node.setAttribute("rel", "noopener noreferrer");
});

export const Markdown = memo(({ text }: { text: string }) => {
  const html = useMemo(
    () => DOMPurify.sanitize(marked.parse(text, { async: false, gfm: true }), { FORBID_TAGS: ["style", "form", "input", "button", "svg", "math"], FORBID_ATTR: ["style", "id", "class"] }),
    [text],
  );
  return <div className="ans" dangerouslySetInnerHTML={{ __html: html }} />;
});

type Tool = Extract<Part, { type: "tool" }>;
export type Decide = (tool: Tool, allow: boolean, forConversation: boolean) => void;

const VERBS: Record<string, string> = { bash: "Run", read: "Read", find: "Find", grep: "Search", write: "Write", edit: "Edit" };
const STATES: Record<Tool["state"], string> = {
  waiting: "Waiting", running: "Working", done: "Done", failed: "Failed", refused: "Not done", interrupted: "Cut off", stopped: "Stopped",
};

export function ToolCall({ tool, decide, busy }: { tool: Tool; decide: Decide; busy: boolean }) {
  const label = <><b>{VERBS[tool.name] ?? tool.name}</b> <code>{tool.subject.split("\n")[0]}</code></>;
  if (tool.ask)
    return (
      <section className="askbox" aria-label={tool.ask.reason}>
        <h3>{tool.ask.reason}</h3>
        <pre>{tool.subject}</pre>
        <Change change={tool.change} />
        <div className="acts">
          <button className="chip pri" disabled={busy} onClick={() => decide(tool, true, false)}>Allow once</button>
          {tool.ask.canAllowAll && (
            <button className="chip" disabled={busy} onClick={() => decide(tool, true, true)}>Allow file changes in this conversation</button>
          )}
          <button className="chip" disabled={busy} onClick={() => decide(tool, false, false)}>Refuse</button>
        </div>
      </section>
    );
  const state = <span className={`ts ${tool.state}`}>{tool.state === "running" && <i className="spin" />}{tool.note ?? STATES[tool.state]}</span>;
  if (!tool.output && !tool.change && !tool.subject.includes("\n")) return <div className="tool"><div className="tl">{label}{state}</div></div>;
  return (
    <details className="tool">
      <summary className="tl"><Icon name="chev" />{label}{state}</summary>
      {tool.subject.includes("\n") && <pre>{tool.subject}</pre>}
      <Change change={tool.change} />
      {tool.output && <pre>{tool.output}</pre>}
    </details>
  );
}

const Change = ({ change }: { change: Tool["change"] }) => (
  <>{change?.map((item, index) => (
    <div className="diff" key={index}>
      {item.before !== undefined && <pre className="old" aria-label="Before">{item.before}</pre>}
      <pre className="new" aria-label="After">{item.after || "(empty)"}</pre>
    </div>
  ))}</>
);

export const Parts = ({ parts, ...rest }: { parts: Part[]; decide: Decide; busy: boolean }) => (
  <>{parts.map((part, index) =>
    part.type === "text" ? <Markdown key={index} text={part.text} />
    : part.type === "thinking" ? <details className="tool" key={index}><summary className="tl"><Icon name="chev" />Thinking</summary><Markdown text={part.text} /></details>
    : <ToolCall key={part.id} tool={part} {...rest} />,
  )}</>
);
