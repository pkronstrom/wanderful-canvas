import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { asksAny, asksOf, canWork, linesOf, previewsBy, quoted, saysOf, stateOf, usedOf, waitingFor } from "../consent.ts";
import type { PluginAnswer, PluginDetail, PluginInfo, PluginOffer, PluginShelf, PluginWant } from "../shared.ts";
import { Fold, Icon } from "./parts.tsx";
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

/** Which plugins there are, and what each may do. */
export function PluginSettings({ plugins, set, loadError, children }: { plugins?: readonly PluginInfo[]; set: (all: PluginInfo[]) => void; loadError?: string; /** What stands below the plugins. */ children?: ReactNode }) {
  const [shelf, setShelf] = useState<PluginShelf>();
  const [error, setError] = useState<{ says: string; id?: string }>();
  const look = () => get<PluginShelf>("plugins/shelf").then(setShelf, (error) => setError({ says: messageOf(error) }));
  useEffect(() => void look(), []);
  if (loadError) return <p className="err" role="alert">{loadError}</p>;
  if (!plugins) return <p>Loading…</p>;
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
  const fresh = shelf?.offers.filter((one) => !one.installed) ?? [];
  const updates = shelf?.offers.filter(({ installed }) => installed).length ?? 0;
  const failed = (id: string) => (error?.id === id ? error.says : undefined);
  const elsewhere = error && ![...plugins, ...fresh].some(({ id }) => id === error.id);
  return (
    <div className="plugins">
      <h2>Plugins</h2>
      <p>A plugin runs sealed off: no files, no web, no programs and no agents, except what you allow here.</p>
      {elsewhere && <p className="err" role="alert">{error.says}</p>}
      <Fold title="Installed" says={countOf(plugins, updates)} needs={!plugins.length || updates > 0 || plugins.some((one) => stateOf(one).asks)}>
      {plugins.map((one) => <Installed key={one.id} plugin={one} update={shelf?.offers.find(({ id, installed }) => installed && id === one.id)} call={call} error={failed(one.id)} />)}
      {!plugins.length && <p>There are none yet.</p>}
      </Fold>
      <Fold title="Available" says={shelf && String(fresh.length)}>
      {fresh.map((one) => <Available key={one.id} offer={one} call={call} error={failed(one.id)} />)}
      {shelf && !fresh.length && <p>Nothing more in {shelf.folder}</p>}
        <OtherFolder call={call} fail={(error) => setError({ says: messageOf(error) })} />
      </Fold>
      {!!shelf?.broken.length && <><h3>Not working</h3>
        {shelf.broken.map(({ id, why, installed }) => (
          <section key={`${id} ${installed}`} className="has">{installed && <Remove name={id} run={() => void call(`${id}/remove`)} />}<b>{id}</b><small>{installed ? "Installed" : `In ${shelf.folder}`}. {why}</small>
            {installed && shelf.offers.some((one) => one.id === id) && <div className="acts"><button className="chip" onClick={() => void call(`${id}/install`)}>Install it again</button></div>}
          </section>
        ))}</>}
      {children}
    </div>
  );
}

const Remove = ({ name, run }: { name: string; run: () => void }) => (
  <button className="ib bin" onClick={run} aria-label={`Remove ${name}`} title="Remove the plugin. What it made stays on your canvases"><Icon name="trash" /></button>
);

const About = ({ of: { version, readme, details } }: { of: { version: string; readme: string; details: PluginDetail[] } }) => (
  <details><summary>Details</summary>
    <dl>{[{ name: "Version", says: version }, ...details].map(({ name, says, code }: PluginDetail) => <div key={name}><dt>{name}</dt><dd>{says ?? <code>{code}</code>}</dd></div>)}</dl>
    {readme && <pre>{readme}</pre>}
  </details>
);

/** Where the focus goes when a question is answered: to the switch, or to the button that asked. */
const controlOf = (id: string) => `plugin-${id}`;
const focusOn = (id: string) => setTimeout(() => document.getElementById(controlOf(id))?.focus());

/** One plugin in few words. Its name opens the rest. */
function Row({ of: { name, description }, state, control, question, error, children }: { of: PluginInfo; state?: ReactNode; control: ReactNode; question?: ReactNode; error?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={name}>
      <div className="plug">
        <div>
          <button className="name" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chev" /><b>{name}</b></button>{state}
          <small className={open ? undefined : "short"}>{description}</small>
        </div>
        {control}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {question}
      {open && <div className="rest">{children}</div>}
    </section>
  );
}

function Installed({ plugin: one, update, call, error }: { plugin: PluginInfo; update?: PluginOffer; call: Call; error?: string }) {
  const { id, name, enabled, stamp } = one;
  const [asking, setAsking] = useState<"on" | "update">();
  const state = stateOf(one);
  const previews = previewsBy(one);
  const run = (path: string, body?: unknown) => call(`${id}/${path}`, body, id);
  const done = (went: boolean) => { if (went) { setAsking(undefined); focusOn(id); } };
  const close = () => { setAsking(undefined); focusOn(id); };
  const flip = () => {
    if (asking === "on") close();
    else if (enabled || !asksAny(one)) void run("set", { enabled: !enabled });
    else setAsking("on");
  };
  const toUpdate = () => (update!.news.length || (enabled && asksAny(update!)) ? setAsking("update") : void run("install").then(done));
  // Switched off by the update, because it attaches to something else.
  const stops = enabled && !!update && !update.enabled;
  return (
    <Row of={one} error={error}
      state={<span className="state">{state.asks ? <button className="lk" onClick={() => setAsking("on")} aria-label={`${name}: ${state.says}`}>{state.says}</button> : state.says}
        {update && <button className="lk" onClick={toUpdate} aria-label={`Update ${name}`} title={update.version === one.version ? "The files of this version have changed" : `Version ${update.version}`}>Update</button>}</span>}
      control={<><input type="checkbox" role="switch" id={controlOf(id)} checked={enabled} onChange={flip} aria-label={name} /><Remove name={name} run={() => void run("remove")} /></>}
      question={asking === "on" ? <Question key={stamp} of={one} act={enabled ? undefined : "switch on"} yes={(answer) => run("allow", answer).then(done)} close={close} />
        : asking === "update" && update ? <Question key={update.stamp} of={update} says={update.news} act="update" asks={enabled}
          yes={(answer) => run("install", enabled ? { answer } : {}).then(done)} without={enabled && (stops || asksAny(update)) ? () => run("install").then(done) : undefined} stops={stops} close={close} /> : undefined}>
      {one.types.length > 0 && <div role="group" aria-label="Kinds of links">
        {one.types.map(({ id: type, name, shows, on }) => <Tick key={type} on={on} set={(on) => void run("set", { type: { id: type, on } })} says={shows}>{name}</Tick>)}
        {previews && <Tick on={previews.page!.agents} set={(agents) => void run("set", { want: { name: previews.name, agents }, stamp })} says="An agent can put words of your project into an address, and its site gets them before you see it">Also load links from agents by themselves</Tick>}
      </div>}
      {one.serves && <ServedModels plugin={id} on={`${enabled} ${one.wants.map(({ on }) => on)}`} />}
      {(one.wants.length > 0 || one.agents) && <details><summary>Choose one by one</summary>
        {usedOf(one).map((want) => <Want key={want.name} want={want} on={want.on} set={(on) => void run("set", { want: { name: want.name, on }, stamp })}>{!want.program && !want.sound && <Service want={want} run={run} />}</Want>)}
        {one.agents && <Agents says={one.agents.says} on={one.agents.on} set={(agents) => void run("set", { agents, stamp })} />}
      </details>}
      <About of={one} />
    </Row>
  );
}

function Available({ offer: one, call, error }: { offer: PluginOffer; call: Call; error?: string }) {
  const [asking, setAsking] = useState(false);
  const close = () => { setAsking(false); focusOn(one.id); };
  return (
    <Row of={one} error={error} control={<button className="chip" id={controlOf(one.id)} aria-label={`Install ${one.name}`} aria-expanded={asking} onClick={() => setAsking(!asking)}>Install</button>}
      question={asking && <Question key={one.stamp} of={one} says={one.does.map((does) => `${does}.`)} act="install" yes={(answer) => call(`${one.id}/install`, { answer }, one.id).then((went) => { if (went) focusOn(one.id); })} close={close} />}>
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
            {runs.length > 0 && <details><summary>{runs.length > 1 ? `${runs.length} commands` : "The command"}</summary>{runs.map((line, at) => <code key={at}>{line}</code>)}</details>}</li>)}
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
    <details><summary>Service</summary>
      <form onSubmit={save}>
        <input name="address" key={address} defaultValue={address} placeholder="https://…" aria-label={`Address for: ${why}`} autoComplete="off" spellCheck={false} />
        {needsKey && <input name="key" type="password" placeholder={hasKey ? "Key is saved" : "Key"} aria-label={`Key for: ${why}`} autoComplete="off" />}
        <button className="chip">Save</button>
      </form>
    </details>
  );
}

function OtherFolder({ call, fail }: { call: Call; fail: (error: unknown) => void }) {
  const [folder, setFolder] = useState("");
  return (
    <details><summary>Install from another folder</summary>
      <p>Only from somebody you trust as much as yourself: a program that you allow runs with your own rights.</p>
      <form onSubmit={(event) => { event.preventDefault(); if (folder.trim()) void call("add", { folder }).then((done) => done && setFolder("")); }}>
        <input name="folder" value={folder} onChange={(event) => setFolder(event.target.value)} placeholder="Folder of a plugin" aria-label="Folder of a plugin" autoComplete="off" spellCheck={false} />
        {HERE && <button type="button" className="chip" onClick={() => void post<{ path?: string }>("pick-folder").then(({ path }) => path && setFolder(path), fail)}>Choose…</button>}
        <button className="chip" disabled={!folder.trim()}>Install</button>
      </form>
    </details>
  );
}
