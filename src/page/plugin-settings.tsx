import { createContext, type FormEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { asksAny, asksOf, canWork, linesOf, previewsBy, quoted, saysOf, stateOf, usedOf, waitingFor } from "../consent.ts";
import type { PluginAnswer, PluginDetail, PluginInfo, PluginOffer, PluginShelf, PluginWant } from "../shared.ts";
import { Fold, Icon, Row } from "./parts.tsx";
import { get, messageOf, post } from "./api.ts";
import { HERE } from "./look.ts";
import { forgetPages } from "./plugin.tsx";
import { ServedModels } from "./served.tsx";

/** `id`: the plugin that it is about, where a problem is shown. */
type Call = (path: string, body?: unknown, id?: string) => Promise<boolean>;

/** The installed ones in a few words, for when their list is closed. */
function countOf(plugins: readonly PluginInfo[], updates: number): string {
  const [on, asks] = [plugins.filter(({ enabled }) => enabled).length, plugins.filter((one) => stateOf(one).asks).length];
  return [`${on} of ${plugins.length} on`, ...(asks ? [`${asks} ${asks > 1 ? "need" : "needs"} your OK`] : []), ...(updates ? [`${updates} ${updates > 1 ? "updates" : "update"}`] : [])].join(" · ");
}

/** What is installed and what is on the shelf, with everything that changes it. The lists of plugins and of providers share it. */
export type Manager = { plugins?: readonly PluginInfo[]; shelf?: PluginShelf; loadError?: string; error?: { says: string; id?: string }; fail(error: unknown): void; call: Call };
export function usePlugins(plugins: readonly PluginInfo[] | undefined, set: (all: PluginInfo[]) => void, loadError?: string): Manager {
  const [shelf, setShelf] = useState<PluginShelf>();
  const [error, setError] = useState<Manager["error"]>();
  const fail = (error: unknown) => setError({ says: messageOf(error) });
  const look = () => get<PluginShelf>("plugins/shelf").then(setShelf, fail);
  useEffect(() => void look(), []);
  const refresh = async () => { set(await get<PluginInfo[]>("plugins")); await look(); };
  const call: Call = async (path, body, id) => {
    setError(undefined);
    try {
      await post(`plugins/${path}`, body);
      forgetPages();
      await refresh();
      return true;
    } catch (error) {
      // It may have been refused because the plugin is another one by now. Then that one is shown.
      await refresh().catch(() => {});
      setError({ says: messageOf(error), id });
      return false;
    }
  };
  return { plugins, shelf, loadError, error, fail, call };
}
/** The page of one plugin in Settings, from wherever something of it is shown. */
export const PluginPages = createContext<{ names: Record<string, string>; open(id: string): void }>({ names: {}, open: () => {} });
/** Stands beside whatever a plugin adds to a list. It leads to the page of that plugin. `beside`: the name that is there already. */
export function AddedBy({ plugin, beside }: { plugin?: string; beside: string }) {
  const { names, open } = useContext(PluginPages);
  const name = plugin && names[plugin];
  if (!name) return null;
  return <button className="addedby" onClick={() => open(plugin)} aria-label={`From the plugin ${name}`} title={`From the plugin ${name}. Opens its page`}>{name === beside ? "Plugin" : name}</button>;
}

export const updateOf = ({ shelf }: Manager, plugin: string) => shelf?.offers.find(({ id, installed }) => installed && id === plugin);

/** Which plugins there are. What each may do is on its own page. */
export function PluginSettings({ manager }: { manager: Manager }) {
  const { plugins, shelf, loadError, error, fail, call } = manager;
  if (loadError) return <p className="err" role="alert">{loadError}</p>;
  if (!plugins) return <p>Loading…</p>;
  const offers = shelf?.offers ?? [];
  const fresh = offers.filter((one) => !one.installed);
  const updates = offers.length - fresh.length;
  const elsewhere = error && ![...plugins, ...fresh].some(({ id }) => id === error.id);
  return (
    <div className="plugins">
      <h2>Plugins</h2>
      <p>A plugin runs sealed off: no files, no web, no programs and no agents, except what you allow on its page.</p>
      {elsewhere && <p className="err" role="alert">{error.says}</p>}
      <Fold title="Installed" says={countOf(plugins, updates)} needs>
      {plugins.map((one) => <Installed key={one.id} plugin={one} manager={manager} />)}
      {!plugins.length && <p>There are none yet.</p>}
      </Fold>
      <Fold title="Available" says={shelf && String(fresh.length)}>
      {fresh.map((one) => <Available key={one.id} offer={one} call={call} error={error?.id === one.id ? error.says : undefined} />)}
      {shelf && !fresh.length && <p>Nothing more in {shelf.folder}</p>}
        <details><summary>Install from another folder</summary><OtherFolder what="plugin" call={call} fail={fail} /></details>
      </Fold>
      {!!shelf?.broken.length && <><h3>Not working</h3>
        {shelf.broken.map(({ id, why, installed }) => (
          <section key={`${id} ${installed}`}><b>{id}</b><small>{installed ? "Installed" : `In ${shelf.folder}`}. {why}</small>
            {installed && <>{shelf.offers.some((one) => one.id === id) && <div className="acts"><button className="chip" onClick={() => void call(`${id}/install`)}>Install it again</button></div>}<Delete name={id} run={() => call(`${id}/remove`)} /></>}
          </section>
        ))}</>}
    </div>
  );
}

/** Deletes a plugin, after a question. Switching one off is something else, and loses nothing. */
function Delete({ name, run }: { name: string; run: () => Promise<boolean> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking) return <button className="chip bad" onClick={() => setAsking(true)}>Delete plugin…</button>;
  return (
    <div className="consent" role="group" aria-label={`Delete ${name}?`} onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setAsking(false);
    }}>
      <b>Delete {name}?</b>
      <p>What you allowed it is forgotten, and so are addresses and keys that you gave it. What it made stays on your canvases. To keep all that, switch it off instead.</p>
      <div className="acts">
        <button className="chip bad" disabled={busy} onClick={() => { setBusy(true); void run().finally(() => setBusy(false)); }}>Delete</button>
        <button className="chip" autoFocus onClick={() => setAsking(false)}>Cancel</button>
      </div>
    </div>
  );
}

const About = ({ of: { version, readme, details } }: { of: { version: string; readme: string; details: PluginDetail[] } }) => (
  <>
    <dl>{[{ name: "Version", says: version }, ...details].map(({ name, says, code }: PluginDetail) => <div key={name}><dt>{name}</dt><dd>{says ?? <code>{code}</code>}</dd></div>)}</dl>
    {readme && <details><summary>Read more</summary><pre>{readme}</pre></details>}
  </>
);

const focusOn = (id: string) => setTimeout(() => document.getElementById(id)?.focus());

/** The switch of a plugin, how it stands and what it asks: the same in every list and on its page. */
function useSwitch(one: PluginInfo, manager: Manager) {
  const { id, name, enabled, stamp } = one;
  const update = updateOf(manager, id);
  const [asking, setAsking] = useState<"on" | "update">();
  const at = useRef<HTMLInputElement>(null);
  const state = stateOf(one);
  const run = (path: string, body?: unknown) => manager.call(`${id}/${path}`, body, id);
  const close = () => { setAsking(undefined); setTimeout(() => at.current?.focus()); };
  const done = (went: boolean) => { if (went) close(); };
  const flip = () => {
    if (asking === "on") close();
    else if (enabled || !asksAny(one)) void run("set", { enabled: !enabled });
    else setAsking("on");
  };
  const toUpdate = () => (update!.news.length || (enabled && asksAny(update!)) ? setAsking("update") : void run("install").then(done));
  // Switched off by the update, because it attaches to something else.
  const stops = enabled && !!update && !update.enabled;
  return {
    run,
    error: manager.error?.id === id ? manager.error.says : undefined,
    state: <>{state.asks ? <button className="lk" onClick={() => setAsking("on")} aria-label={`${name}: ${state.says}`}>{state.says}</button> : state.says}
      {update && <button className="lk" onClick={toUpdate} aria-label={`Update ${name}`} title={update.version === one.version ? "The files of this version have changed" : `Version ${update.version}`}>Update</button>}</>,
    control: <input type="checkbox" role="switch" ref={at} checked={enabled} onChange={flip} aria-label={name} />,
    question: asking === "on" ? <Question key={stamp} of={one} act={enabled ? undefined : "switch on"} yes={(answer) => run("allow", answer).then(done)} close={close} />
      : asking === "update" && update ? <Question key={update.stamp} of={update} says={update.news} act="update" asks={enabled}
        yes={(answer) => run("install", enabled ? { answer } : {}).then(done)} without={enabled && (stops || asksAny(update)) ? () => run("install").then(done) : undefined} stops={stops} close={close} /> : undefined,
  };
}

const rowOf = (id: string) => `plugin-${id}`;
function Installed({ plugin: one, manager }: { plugin: PluginInfo; manager: Manager }) {
  const { open } = useContext(PluginPages);
  const { state, control, question, error } = useSwitch(one, manager);
  return <Row name={one.name} id={rowOf(one.id)} go={() => open(one.id)} about={one.description} state={state} control={control} question={question} error={error} />;
}

/** What a plugin gives to the list of providers: a row like any other there, with its models. */
export function ServingPlugin({ plugin: one, manager }: { plugin: PluginInfo; manager: Manager }) {
  const { state, control, question, error } = useSwitch(one, manager);
  return (
    <Row name={one.name} about={one.description} state={<><AddedBy plugin={one.id} beside={one.name} />{state}</>} control={control} question={question} error={error}>
      {one.enabled && <ServedModels plugin={one.id} on={`${one.enabled} ${one.wants.map(({ on }) => on)}`} />}
    </Row>
  );
}

/** All about one plugin. Made from what its manifest says: a plugin draws nothing here itself. */
export function PluginPage({ plugin: one, manager, back }: { plugin: PluginInfo; manager: Manager; back(): void }) {
  const { id, name, stamp, description, does, types, wants, agents } = one;
  const { state, control, question, error, run } = useSwitch(one, manager);
  const top = useRef<HTMLButtonElement>(null);
  useEffect(() => top.current!.focus({ preventScroll: true }), []);
  const previews = previewsBy(one);
  const leave = () => { back(); focusOn(rowOf(id)); };
  return (
    <div className="plugins plugpage">
      <button className="lk back" ref={top} onClick={leave}><Icon name="chev" />Plugins</button>
      <div className="plug"><div><h2>{name}</h2><span className="state">{state}</span></div>{control}</div>
      <p>{description}</p>
      {error && <p className="err" role="alert">{error}</p>}
      {question}
      <section aria-label="What it adds"><h3>What it adds</h3><ul>{does.map((one) => <li key={one}>{one}</li>)}</ul></section>
      {types.length > 0 && <section aria-label="Kinds of links"><h3>Kinds of links</h3>
        {types.map(({ id: type, name, shows, on }) => <Tick key={type} on={on} set={(on) => void run("set", { type: { id: type, on } })} says={shows}>{name}</Tick>)}
        {previews && <Tick on={previews.page!.agents} set={(agents) => void run("set", { want: { name: previews.name, agents }, stamp })} says="An agent can put words of your project into an address, and its site gets them before you see it">Also load links from agents</Tick>}
      </section>}
      {(wants.length > 0 || agents) && <section aria-label="Permissions"><h3>Permissions</h3>
        {usedOf(one).map((want) => <Want key={want.name} want={want} on={want.on} set={(on) => void run("set", { want: { name: want.name, on }, stamp })}>{!want.program && !want.sound && <Service want={want} run={run} />}</Want>)}
        {agents && <Agents says={agents.says} on={agents.on} set={(agents) => void run("set", { agents, stamp })} />}
      </section>}
      <section aria-label="About"><h3>About</h3><About of={one} /></section>
      <section aria-label="Delete"><Delete name={name} run={() => run("remove").then((went) => { if (went) back(); return went; })} /></section>
    </div>
  );
}

function Available({ offer: one, call, error }: { offer: PluginOffer; call: Call; error?: string }) {
  const [asking, setAsking] = useState(false);
  const close = () => { setAsking(false); focusOn(rowOf(one.id)); };
  return (
    <Row name={one.name} about={one.description} error={error} control={<button className="chip" id={rowOf(one.id)} aria-label={`Install ${one.name}`} aria-expanded={asking} onClick={() => setAsking(!asking)}>Install</button>}
      question={asking && <Question key={one.stamp} of={one} says={one.does.map((does) => `${does}.`)} act="install" yes={(answer) => call(`${one.id}/install`, { answer }, one.id).then((went) => { if (went) focusOn(rowOf(one.id)); })} close={close} />}>
      <About of={one} />
    </Row>
  );
}

/** No name of something that a plugin asks for has this sign. */
const AGENTS = "agents!";
/**
 * The one question before a plugin gets anything: all that a yes allows, in few lines. The answer names exactly these things, and the
 * server allows nothing else. `says`: what else is new. `asks`: false when nothing is to be allowed now. `without`: goes on without allowing.
 */
function Question({ of: plugin, says = [], act, asks = true, yes, without, stops, close }: { of: PluginInfo; says?: string[]; act?: string; asks?: boolean; yes: (answer: PluginAnswer) => Promise<void>; without?: () => Promise<void>; stops?: boolean; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [no, setNo] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { box.current!.focus({ preventScroll: true }); box.current!.scrollIntoView({ block: "nearest" }); }, []);
  const { wants, agents } = asks ? asksOf(plugin) : { wants: [], agents: false };
  const all = [...wants.map(({ name }) => name), ...(agents ? [AGENTS] : [])];
  const some = all.filter((name) => !no.includes(name));
  const pick = (name: string) => ({ on: !no.includes(name), set: (on: boolean) => setNo(on ? no.filter((one) => one !== name) : [...no, name]) });
  const then = act ? `${act[0]!.toUpperCase()}${act.slice(1)}` : "";
  const label = !all.length ? (stops ? `${then} and keep it on` : then || "OK") : !some.length ? (act ? `${then} without these` : "Allow none of these") : `Allow${some.length < all.length ? ` ${some.length} of ${all.length}` : ""}${act ? ` and ${act}` : ""}`;
  const send = (work: () => Promise<void>) => { setBusy(true); void work().finally(() => setBusy(false)); };
  const answer = () => yes({ stamp: plugin.stamp, yes: some.filter((name) => name !== AGENTS), no: wants.map(({ name }) => name).filter((name) => no.includes(name)), ...(agents && { agents: !no.includes(AGENTS) }) });
  const waiting = asks ? waitingFor(plugin) : [];
  return (
    <div className="consent" ref={box} role="group" tabIndex={-1} aria-label={`What ${plugin.name} asks for`} onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      // Only the question is closed, not all of Settings.
      event.preventDefault();
      event.stopPropagation();
      close();
    }}>
      {says.map((one) => <p key={one}>{one}</p>)}
      {all.length > 0 && <>
        <b>It asks for this</b>
        <ul>
          {linesOf(wants).map(({ who, does, learns, runs }) => <li key={who}><b>{who}</b> {does} <span>{learns.map(quoted).join(", ")}</span>
            {runs.length > 0 && <details open><summary>{runs.length > 1 ? `${runs.length} commands` : "The command"}</summary>{runs.map((line, at) => <code key={at}>{line}</code>)}</details>}</li>)}
          {agents && <li><b>Agents</b> are told in every conversation <span>“{plugin.agents!.says}”</span></li>}
        </ul>
        <details><summary>Choose one by one</summary>
          {wants.map((want) => <Want key={want.name} want={want} {...pick(want.name)} />)}
          {agents && <Agents says={plugin.agents!.says} {...pick(AGENTS)} />}
        </details>
      </>}
      {waiting.map((one) => <small key={one}>{one}</small>)}
      {stops && <small>It works with other files or links than before. “Update only” switches it off.</small>}
      <div className="acts">
        <button className="chip pri" disabled={busy} onClick={() => send(answer)}>{label}</button>
        {without && <button className="chip" disabled={busy} onClick={() => send(without)}>Update only</button>}
        <button className="chip" onClick={close}>Cancel</button>
      </div>
    </div>
  );
}

type Choosing = { on: boolean; set: (on: boolean) => void };
const Tick = ({ on, set, off, says, children }: Choosing & { off?: boolean; says: ReactNode; children: ReactNode }) => (
  <label className="tick"><input type="checkbox" checked={on} disabled={off} onChange={() => set(!on)} /><span>{children}<small>{says}</small></span></label>
);
const Want = ({ want, children, ...choosing }: Choosing & { want: PluginWant; children?: ReactNode }) => (
  <div className="want">
    <Tick {...choosing} off={!canWork(want)} says={saysOf(want)}>{quoted(want.why)}</Tick>
    {want.program && <details className="cmdline"><summary title="The whole command"><code>{want.program.found ?? want.program.name} {want.program.line}</code></summary></details>}
    {children}
  </div>
);
const Agents = ({ says, ...choosing }: Choosing & { says: string }) => <div className="want"><Tick {...choosing} says={`Every conversation gets these words: “${says}”`}>Tell agents about its files</Tick></div>;

function Service({ want: { name, why, address, needsKey, hasKey }, run }: { want: PluginWant; run: (path: string, body: unknown) => Promise<boolean> }) {
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const key = String(data.get("key") ?? "");
    void run("set", { want: { name, address: String(data.get("address")), ...(key ? { key } : {}) } });
  };
  return (
    <details><summary>{needsKey ? "Address and key" : "Address"}</summary>
      <form onSubmit={save}>
        <input name="address" key={address} defaultValue={address} placeholder="https://…" aria-label={`Address for: ${why}`} autoComplete="off" spellCheck={false} />
        {needsKey && <input name="key" type="password" placeholder={hasKey ? "Key is saved" : "Key"} aria-label={`Key for: ${why}`} autoComplete="off" />}
        <button className="chip">Save</button>
      </form>
    </details>
  );
}

/** `what`: what the user looks for. Either kind can be installed. */
export function OtherFolder({ what, call, fail }: { what: "plugin" | "provider"; call: Call; fail: (error: unknown) => void }) {
  const [folder, setFolder] = useState("");
  return (
    <>
      <p>Only from somebody you trust as much as yourself: a program that you allow runs with your own rights.</p>
      <form onSubmit={(event) => { event.preventDefault(); if (folder.trim()) void call("add", { folder }).then((done) => done && setFolder("")); }}>
        <input name="folder" value={folder} onChange={(event) => setFolder(event.target.value)} placeholder={`Folder of a ${what}`} aria-label={`Folder of a ${what}`} autoComplete="off" spellCheck={false} />
        {HERE && <button type="button" className="chip" onClick={() => void post<{ path?: string }>("pick-folder").then(({ path }) => path && setFolder(path), fail)}>Choose…</button>}
        <button className="chip" disabled={!folder.trim()}>Install</button>
      </form>
    </>
  );
}
