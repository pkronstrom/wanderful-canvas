import { createContext, type FormEvent, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Exchange, type Item, MAX_DATA, type PluginInfo } from "../shared.ts";
import { bytesOf, get, messageOf, post } from "./api.ts";
import { useCommands, useViewing } from "./commands.ts";
import { Keeper, type Told } from "./keeper.ts";
import { HERE } from "./look.ts";
import { Icon } from "./parts.tsx";
import { MOST, proposalOf } from "./proposal.ts";
import { quoted, sourced } from "./quote.ts";

export const PluginsContext = createContext<readonly PluginInfo[]>([]);
/** The plugin that shows this box, when there is one and it is on. A file too big to save again is shown as text. */
export function usePlugin(item: Item): PluginInfo | undefined {
  const all = useContext(PluginsContext);
  const name = item.title.toLowerCase();
  return item.kind === "file" && item.gives !== "name" && !item.problem && item.file!.size <= MAX_DATA ? all.find((one) => one.enabled && one.opens.some((end) => name.endsWith(end))) : undefined;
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
/** The colours are those of the place where it stands: a theme may give boxes others than the page. */
const lookOf = (at: Element) => {
  const style = getComputedStyle(at);
  return { dark: document.documentElement.hasAttribute("data-dark"), font: getComputedStyle(document.body).fontFamily, text: Number(style.getPropertyValue("--text")) || 1, colours: Object.fromEntries(COLOURS.map((name) => [name, style.getPropertyValue(`--${name}`).trim()])) };
};
/** What the plugin says to us. Everything it sends is only data. */
type Said =
  /** `rev`: which content it was made on, from `init` or `data`. */
  | { type: "save"; text: string; rev: number }
  | { type: "state"; text: string }
  | { type: "selection"; label: string; text: string }
  | { type: "done"; proposal: string }
  | { type: "ask"; id: number; what: string; values: Record<string, unknown> };

/**
 * A file that a plugin shows. The plugin runs in a sealed frame and talks to us through one port: we hold the file, ask
 * the web for it where the user allowed that, and send questions to agents only when the user presses our button.
 */
export function PluginCard({ item, plugin, large, exchanges = [] }: { item: Item; plugin: PluginInfo; large?: boolean; exchanges?: readonly Exchange[] }) {
  const act = useCommands();
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort>(undefined);
  const [html, setHtml] = useState<{ version: string; text: string }>();
  const [ready, setReady] = useState(false);
  const [{ problem, unsaved }, setTold] = useState<Told>({});
  const [selection, setSelection] = useState<{ label: string; text: string }>();
  const commands = useRef(act);
  commands.current = act;
  const [keeper] = useState(() => new Keeper({
    read: async (hash) => new TextDecoder().decode(await bytesOf(hash)),
    save: (text, based) => commands.current.saveData(item.id, text, based),
    copy: (text) => {
      const end = plugin.opens.find((one) => item.title.toLowerCase().endsWith(one)) ?? "";
      return commands.current.keepCopy(item.id, `${item.title.slice(0, item.title.length - end.length)} (yours)${end}`, text);
    },
    show: (text, rev) => { setReady(true); port.current?.postMessage({ type: "data", text, rev }); },
    tell: (what) => setTold((old) => ({ ...old, ...what })),
    load: (slot) => { try { return JSON.parse(localStorage.getItem(`${slot}:${item.id}`) ?? "null") ?? undefined; } catch { return undefined; } },
    store: (slot, kept) => { try { kept ? localStorage.setItem(`${slot}:${item.id}`, JSON.stringify(kept)) : localStorage.removeItem(`${slot}:${item.id}`); } catch {} },
  }));
  // Only the large one can be changed.
  useEffect(() => { if (large) keeper.resume(); }, []);
  const { hash } = item.file!;
  useEffect(() => void keeper.arrived(hash), [hash]);
  useEffect(() => {
    let gone = false;
    pageOf(plugin).then((text) => !gone && setHtml({ version: plugin.version, text }), (error) => !gone && setTold({ problem: messageOf(error) }));
    return () => void (gone = true);
  }, [plugin.id, plugin.version]);

  const proposal = useMemo(() => (large ? proposalOf(plugin.id, item.id, exchanges) : undefined), [large, plugin.id, item.id, exchanges]);
  const viewing = useViewing();
  const isNew = proposal && !viewing && localStorage.getItem(`proposal:${item.id}`) !== proposal.id;
  const hear = (said: Said) => {
    // In view mode it gets back what there is, so it does not show a change that is not kept.
    if (viewing && (said.type === "save" || said.type === "done")) { if (said.type === "save") port.current?.postMessage({ type: "data", text: keeper.text, rev: keeper.rev }); }
    else if (said.type === "save" && large && typeof said.text === "string") keeper.edited(said.text, said.rev);
    else if (said.type === "state" && large && typeof said.text === "string" && said.text.length <= MOST) { try { localStorage.setItem(`view:${item.id}`, said.text); } catch {} }
    else if (said.type === "selection" && typeof said.text === "string" && typeof said.label === "string") setSelection(said.text ? { label: said.label.slice(0, 200), text: tight(said.text.slice(0, MOST)) } : undefined);
    else if (said.type === "done") { try { localStorage.setItem(`proposal:${item.id}`, String(said.proposal).slice(0, 100)); } catch {} }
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
    frame.current!.contentWindow!.postMessage({ type: "init", large: !!large, title: item.title, text: keeper.text, rev: keeper.rev, view: localStorage.getItem(`view:${item.id}`) ?? "", may, look: lookOf(frame.current!), proposal: isNew ? proposal : undefined }, "*", [channel.port2]);
  };
  useEffect(() => {
    const ready = (event: MessageEvent) => { if (event.source && event.source === frame.current?.contentWindow && event.data === "ready") start(); };
    addEventListener("message", ready);
    return () => removeEventListener("message", ready);
  });
  useEffect(() => () => port.current?.close(), []);
  useEffect(() => { if (isNew) port.current?.postMessage({ type: "proposal", proposal }); }, [proposal?.id, viewing]);

  return (
    <div className={`pl ${large ? "large" : ""}`} onDoubleClick={() => !large && act.openReader(item.id)}>
      {problem && <p className="what" role="alert">{problem}</p>}
      {unsaved && <p className="what" role="alert">Your last change is not saved. <button className="lk" onClick={() => keeper.again()}>Try again</button></p>}
      {html === undefined || !ready ? !problem && <p className="what">Loading…</p>
        // What is allowed is told at the start, so a change starts it again. So does a newer version.
        : <iframe key={`${html.version} ${JSON.stringify(plugin.wants)}`} ref={frame} src="/frame" title={`${item.title}, ${plugin.name}`} sandbox="allow-scripts" tabIndex={large ? 0 : -1} onLoad={() => frame.current?.contentWindow?.postMessage(html.text, "*")} />}
      {large && !viewing && <AskAgent item={item} selection={selection} />}
    </div>
  );
}
/** No empty stretches, behind which something could go unseen. */
const tight = (text: string) => text.split("\n").filter((line, at, all) => line.trim() || (at > 0 && all[at - 1]!.trim())).join("\n");
const hostOf = (address: string) => { try { return new URL(address.replace(/\{\w+\}/g, "x")).host; } catch { return ""; } };

/** Drawn by us, outside the frame: only the user's press here sends something to an agent. */
function AskAgent({ item, selection }: { item: Item; selection?: { label: string; text: string } }) {
  const act = useCommands();
  const [text, setText] = useState("");
  const [look, setLook] = useState(true);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const pending = useRef<{ words: string; id: string }>(undefined);
  /** Since when the user can see what goes along. */
  const since = useRef(0);
  useLayoutEffect(() => { since.current = Date.now(); setLook(true); }, [selection?.text]);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    // The plugin could change it just before the press.
    const early = Date.now() - since.current < 1000;
    setChanged(early);
    if (early) return;
    const question = selection ? `${quoted(selection.text)}\n${sourced(item.title)}\n\n${text.trim()}` : text.trim();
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
      <p>Goes along: {selection ? <><button type="button" className="lk" aria-expanded={look} onClick={() => setLook(!look)}>{selection.label}</button></> : "the whole file"}{selection && `, ${selection.text.length.toLocaleString("en")} characters`}</p>
      {changed && <p role="alert">What goes along has just changed. Look at it, then send again.</p>}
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
