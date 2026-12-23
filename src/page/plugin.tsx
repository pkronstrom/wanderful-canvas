import { createContext, type FormEvent, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Exchange, Item, PluginInfo } from "../shared.ts";
import { bytesOf, get, messageOf, post } from "./api.ts";
import { useCommands } from "./commands.ts";
import { quoted } from "./exchange.tsx";
import { HERE } from "./look.ts";
import { Icon } from "./parts.tsx";

export const PluginsContext = createContext<readonly PluginInfo[]>([]);
/** The plugin that shows this box, when there is one and it is on. */
export function usePlugin(item: Item): PluginInfo | undefined {
  const all = useContext(PluginsContext);
  const name = item.title.toLowerCase();
  return item.kind === "file" && item.gives !== "name" && !item.problem ? all.find((one) => one.enabled && one.opens.some((end) => name.endsWith(end))) : undefined;
}

const pages = new Map<string, Promise<string>>();
const pageOf = ({ id, version }: PluginInfo) => {
  const key = `${id} ${version}`;
  if (!pages.has(key)) pages.set(key, get<{ html: string }>(`plugins/${id}/page`).then(({ html }) => html, (error) => { pages.delete(key); throw error; }));
  return pages.get(key)!;
};
/** After a change in the settings, a plugin may be another one with the same name. */
export const forgetPages = () => pages.clear();

const COLOURS = ["sea", "ink", "mut", "line", "hair", "paper", "soft", "deep", "fill", "on", "mag", "grid"];
const lookOf = () => {
  const style = getComputedStyle(document.documentElement);
  return { dark: document.documentElement.hasAttribute("data-dark"), font: getComputedStyle(document.body).fontFamily, text: Number(style.getPropertyValue("--text")) || 1, colours: Object.fromEntries(COLOURS.map((name) => [name, style.getPropertyValue(`--${name}`).trim()])) };
};
/** Characters of what a plugin remembers about its view, and of what it gives along with a question. */
const MOST = 20_000;

/** What the plugin says to us. Everything it sends is only data. */
type Said =
  | { type: "save"; text: string }
  | { type: "state"; text: string }
  | { type: "selection"; label: string; text: string }
  | { type: "done"; proposal: string }
  | { type: "ask"; id: number; what: string; values: Record<string, unknown> };

/** The newest thing an agent proposed for this box: a block in its answer that is marked with the plugin's id. */
function proposalOf(plugin: PluginInfo, item: Item, exchanges: readonly Exchange[]): { id: string; text: string } | undefined {
  for (const one of [...exchanges].sort((a, b) => b.createdAt - a.createdAt)) {
    if (!one.closed || !one.used?.some((used) => used.id === item.id)) continue;
    const words = one.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
    const block = [...words.matchAll(/^```([\w-]+)[ \t]*\n([\s\S]*?)^```/gm)].findLast(([, mark]) => mark === plugin.id)?.[2];
    if (block) return { id: one.id, text: block.slice(0, MOST) };
  }
  return undefined;
}

/**
 * A file that a plugin shows. The plugin runs in a sealed frame and talks to us through one port: we hold the file, ask
 * the web for it where the user allowed that, and send questions to agents only when the user presses our button.
 */
export function PluginCard({ item, plugin, large, exchanges = [] }: { item: Item; plugin: PluginInfo; large?: boolean; exchanges?: readonly Exchange[] }) {
  const act = useCommands();
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort>(undefined);
  const [html, setHtml] = useState<string>();
  const [first, setFirst] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [unsaved, setUnsaved] = useState(false);
  const [selection, setSelection] = useState<{ label: string; text: string }>();
  const hash = item.file!.hash;
  /** `base`: the content that the plugin has. */
  const file = useRef({ now: hash, base: "", busy: false, next: undefined as string | undefined, skip: "" });
  file.current.now = hash;

  /** What the plugin has now. A frame that starts again gets this. */
  const latestText = useRef("");
  const sync = useCallback(async () => {
    const { now, base, busy, next, skip } = file.current;
    // Our own change has arrived, so whatever comes after it is news, also when it is what was there before.
    if (now === base) file.current.skip = "";
    if (busy || next !== undefined || now === base || now === skip) return;
    try {
      const text = new TextDecoder().decode(await bytesOf(now));
      if (file.current.now !== now || file.current.busy || file.current.next !== undefined) return;
      file.current.base = now;
      latestText.current = text;
      setFirst((had) => had ?? text);
      port.current?.postMessage({ type: "data", text });
    } catch (error) {
      setProblem(messageOf(error));
    }
  }, []);
  useEffect(() => void sync(), [hash, sync]);
  useEffect(() => {
    let gone = false;
    pageOf(plugin).then((text) => !gone && setHtml(text), (error) => !gone && setProblem(messageOf(error)));
    return () => void (gone = true);
  }, [plugin.id, plugin.version]);

  const save = async () => {
    const { current: it } = file;
    if (it.busy || it.next === undefined) return;
    const text = it.next;
    it.next = undefined;
    it.busy = true;
    // Until we hear of our own change, the older content is no news.
    const was = it.now;
    const done = await act.saveData(item.id, text, it.base);
    it.busy = false;
    if (done === "conflict") {
      it.next = undefined;
      it.skip = "";
      it.base = "";
      setProblem("This was changed somewhere else at the same time. Your last change here was not kept.");
    } else if (done) {
      it.base = done.hash;
      it.skip = it.now === done.hash ? "" : was;
      latestText.current = text;
      setProblem(undefined);
      setUnsaved(false);
    } else if (it.next === undefined) {
      it.next = text;
      return setUnsaved(true);
    }
    // A pause, so a plugin cannot keep the disk busy.
    if (it.next !== undefined) setTimeout(() => void save(), 300);
    else void sync();
  };
  const proposal = useMemo(() => (large ? proposalOf(plugin, item, exchanges) : undefined), [large, plugin, item.id, exchanges]);
  const isNew = proposal && localStorage.getItem(`proposal:${item.id}`) !== proposal.id;
  const hear = (said: Said) => {
    if (said.type === "save" && large && typeof said.text === "string") { file.current.next = said.text; void save(); }
    else if (said.type === "state" && large && typeof said.text === "string" && said.text.length <= MOST) { try { localStorage.setItem(`view:${item.id}`, said.text); } catch {} }
    else if (said.type === "selection" && typeof said.text === "string" && typeof said.label === "string") setSelection(said.text ? { label: said.label.slice(0, 200), text: said.text.slice(0, MOST) } : undefined);
    else if (said.type === "done") { try { if (proposal) localStorage.setItem(`proposal:${item.id}`, proposal.id); } catch {} }
    else if (said.type === "ask" && typeof said.what === "string") {
      const { id } = said;
      post(`plugins/${plugin.id}/ask/${encodeURIComponent(said.what)}`, { values: said.values }).then((answer) => port.current?.postMessage({ type: "answer", id, answer }), (error) => port.current?.postMessage({ type: "answer", id, error: messageOf(error) }));
    }
  };
  const latest = useRef(hear);
  latest.current = hear;
  const start = () => {
    port.current?.close();
    const channel = new MessageChannel();
    port.current = channel.port1;
    channel.port1.onmessage = ({ data }) => { if (data && typeof data === "object") latest.current(data as Said); };
    const may = Object.fromEntries(plugin.wants.filter((want) => want.on && want.address).map((want) => [want.name, hostOf(want.address!)]));
    frame.current!.contentWindow!.postMessage({ type: "init", large: !!large, title: item.title, text: latestText.current, view: localStorage.getItem(`view:${item.id}`) ?? "", may, look: lookOf(), proposal: isNew ? proposal : undefined }, "*", [channel.port2]);
    // What came while the frame was starting.
    file.current.base === file.current.now || void sync();
  };
  useEffect(() => {
    const ready = (event: MessageEvent) => { if (event.source && event.source === frame.current?.contentWindow && event.data === "ready") start(); };
    addEventListener("message", ready);
    return () => removeEventListener("message", ready);
  });
  useEffect(() => () => port.current?.close(), []);
  useEffect(() => { if (isNew) port.current?.postMessage({ type: "proposal", proposal }); }, [proposal?.id]);

  return (
    <div className={`pl ${large ? "large" : ""}`} onDoubleClick={() => !large && act.openReader(item.id)}>
      {problem && <p className="what" role="alert">{problem}</p>}
      {unsaved && <p className="what" role="alert">Your last change is not saved. <button className="lk" onClick={() => void save()}>Try again</button></p>}
      {html === undefined || first === undefined ? !problem && <p className="what">Loading…</p>
        // What is allowed is told at the start, so a change starts it again.
        : <iframe key={JSON.stringify(plugin.wants)} ref={frame} src="/frame" title={`${item.title}, ${plugin.name}`} sandbox="allow-scripts" tabIndex={large ? 0 : -1} onLoad={() => frame.current?.contentWindow?.postMessage(html, "*")} />}
      {large && <AskAgent item={item} selection={selection} />}
    </div>
  );
}
const hostOf = (address: string) => { try { return new URL(address.replace(/\{\w+\}/g, "x")).host; } catch { return ""; } };

/** Drawn by us, outside the frame: only the user's press here sends something to an agent. */
function AskAgent({ item, selection }: { item: Item; selection?: { label: string; text: string } }) {
  const act = useCommands();
  const [text, setText] = useState("");
  const [look, setLook] = useState(true);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ words: string; id: string }>(undefined);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    const question = selection ? `${quoted(selection.text)}\n> (from “${item.title}”)\n\n${text.trim()}` : text.trim();
    if (pending.current?.words !== question) pending.current = { words: question, id: crypto.randomUUID() };
    setBusy(true);
    const { id } = pending.current;
    if (!(await act.branch({ id, question, questionId: `${id}-1`, items: [item.id], named: selection && [item.id] }))) setBusy(false);
  };
  return (
    <form className="pa" onSubmit={send}>
      {look && selection && <pre>{selection.text}</pre>}
      <div><input name="ask" value={text} autoComplete="off" onChange={(event) => setText(event.target.value)} placeholder="Ask an agent about this" aria-label={`Ask an agent about ${item.title}`} />
        <button className="chip" disabled={!text.trim() || busy}><Icon name="send" />Send to agent</button></div>
      <p>Goes along: {selection ? <><button type="button" className="lk" aria-expanded={look} onClick={() => setLook(!look)}>{selection.label}</button></> : "the whole file"}</p>
    </form>
  );
}

/** Which plugins there are, and what each may do. */
export function PluginSettings({ plugins, set, close }: { plugins: readonly PluginInfo[]; set: (all: PluginInfo[]) => void; close: () => void }) {
  const [folder, setFolder] = useState("");
  const [error, setError] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => box.current?.focus(), []);
  const call = async (path: string, body?: unknown) => {
    setError(undefined);
    try {
      await post(`plugins/${path}`, body);
      forgetPages();
      set(await get<PluginInfo[]>("plugins"));
      return true;
    } catch (error) {
      setError(messageOf(error));
      return false;
    }
  };
  return (
    <div className="cover" onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="sheet ps" ref={box} tabIndex={-1} role="dialog" aria-label="Plugins" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
        <header><h2>Plugins</h2><button className="ib" onClick={close} aria-label="Close" title="Close"><Icon name="close" /></button></header>
        <p>A plugin runs sealed off: no files, no web and no agents, except what you allow here.</p>
        {error && <p className="err" role="alert">{error}</p>}
        <div className="pick">
          {plugins.map((one) => (
            <section key={one.id}>
              <label className="on"><input type="checkbox" checked={one.enabled} onChange={() => void call(`${one.id}/set`, { enabled: !one.enabled })} /><span><b>{one.name}</b> {one.version}<small>{one.description} It opens every box whose name ends in {one.opens.join(", ")}.</small></span></label>
              {one.wants.map((want) => (
                <div className="want" key={want.name}>
                  <label><input type="checkbox" checked={want.on} disabled={!one.enabled || !want.address} onChange={() => void call(`${one.id}/set`, { want: { name: want.name, on: !want.on } })} /><span>{want.why}<small>{want.address ? `${hostOf(want.address)} learns ${want.learns}` : `Needs the address of a service. It learns ${want.learns}`}</small></span></label>
                  <details><summary>Service</summary>
                    <form onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); const key = String(data.get("key") ?? ""); void call(`${one.id}/set`, { want: { name: want.name, address: String(data.get("address")), ...(key ? { key } : {}) } }); }}>
                      <input name="address" key={want.address} defaultValue={want.address} placeholder="https://…" aria-label={`Address for: ${want.why}`} autoComplete="off" spellCheck={false} />
                      {want.needsKey && <input name="key" type="password" placeholder={want.hasKey ? "Key is saved" : "Key"} aria-label={`Key for: ${want.why}`} autoComplete="off" />}
                      <button className="chip">Save</button>
                    </form>
                  </details>
                </div>
              ))}
              <button className="lk" onClick={() => void call(`${one.id}/remove`)}>Remove the plugin</button><small> What it made stays on your canvases.</small>
            </section>
          ))}
          {!plugins.length && <p>There are none yet.</p>}
        </div>
        <form className="addp" onSubmit={(event) => { event.preventDefault(); if (folder.trim()) void call("add", { folder }).then((done) => done && setFolder("")); }}>
          <input name="folder" value={folder} onChange={(event) => setFolder(event.target.value)} placeholder="Folder of a plugin" aria-label="Folder of a plugin" autoComplete="off" spellCheck={false} />
          {HERE && <button type="button" className="chip" onClick={() => void post<{ path?: string }>("pick-folder").then(({ path }) => path && setFolder(path), (error) => setError(messageOf(error)))}>Choose…</button>}
          <button className="chip" disabled={!folder.trim()}>Install</button>
        </form>
      </div>
    </div>
  );
}
