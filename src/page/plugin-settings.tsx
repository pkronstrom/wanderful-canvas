import { createContext, type FormEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { missingOf, previewsBy, programsOf, reachesOf, stateOf, usedOf } from "../plugin-state.ts";
import type { PluginInfo, PluginOffer, PluginShelf, PluginWant } from "../shared.ts";
import { Fold, Icon, Row } from "./parts.tsx";
import { get, messageOf, post } from "./api.ts";
import { HERE } from "./look.ts";
import { forgetPages } from "./plugin.tsx";
import { ServedModels } from "./served.tsx";

/** `id`: the plugin that it is about, where a problem is shown. */
type Call = (path: string, body?: unknown, id?: string) => Promise<boolean>;

/** The installed ones in a few words, for when their list is closed. */
function countOf(plugins: readonly PluginInfo[], updates: number): string {
  const on = plugins.filter(({ enabled }) => enabled).length;
  return [`${on} of ${plugins.length} on`, ...(updates ? [`${updates} ${updates > 1 ? "updates" : "update"}`] : [])].join(" · ");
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
      await refresh().catch(() => {}); // it may be gone or changed by now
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

/** Which plugins there are. All else about one is on its own page. */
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
      <p>A plugin that is on can use what it needs for its job, and nothing else.</p>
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
      <p>Addresses and keys that you gave it are forgotten. What it made stays on your canvases. To keep all that, switch it off instead.</p>
      <div className="acts">
        <button className="chip bad" disabled={busy} onClick={() => { setBusy(true); void run().finally(() => setBusy(false)); }}>Delete</button>
        <button className="chip" autoFocus onClick={() => setAsking(false)}>Cancel</button>
      </div>
    </div>
  );
}

const About = ({ of: one }: { of: PluginInfo }) => (
  <>
    <small>{[`Version ${one.version}.`, reachesOf(one)].filter(Boolean).join(" ")}</small>
    {one.readme && <details><summary>Read more</summary><pre>{one.readme}</pre></details>}
  </>
);

const focusOn = (id: string) => setTimeout(() => document.getElementById(id)?.focus());

/** The switch of a plugin and how it stands: the same in every list and on its page. */
function useSwitch(one: PluginInfo, manager: Manager) {
  const { id, name, enabled } = one;
  const update = updateOf(manager, id);
  const run = (path: string, body?: unknown) => manager.call(`${id}/${path}`, body, id);
  return {
    run,
    error: manager.error?.id === id ? manager.error.says : undefined,
    state: <>{stateOf(one)}
      {update && <button className="lk" onClick={() => void run("install")} aria-label={`Update ${name}`} title={update.version === one.version ? "The files of this version have changed" : `Version ${update.version}`}>Update</button>}</>,
    control: <input type="checkbox" role="switch" checked={enabled} onChange={() => void run("set", { enabled: !enabled })} aria-label={name} />,
  };
}

const rowOf = (id: string) => `plugin-${id}`;
function Installed({ plugin: one, manager }: { plugin: PluginInfo; manager: Manager }) {
  const { open } = useContext(PluginPages);
  const { state, control, error } = useSwitch(one, manager);
  return <Row name={one.name} id={rowOf(one.id)} go={() => open(one.id)} about={one.description} state={state} control={control} error={error} />;
}

/** What a plugin gives to the list of providers: a row like any other there, with its models. */
export function ServingPlugin({ plugin: one, manager }: { plugin: PluginInfo; manager: Manager }) {
  const { state, control, error } = useSwitch(one, manager);
  return (
    <Row name={one.name} about={one.description} state={<><AddedBy plugin={one.id} beside={one.name} />{state}</>} control={control} error={error}>
      {one.enabled && <ServedModels plugin={one.id} on={String(one.enabled)} />}
    </Row>
  );
}

/** All about one plugin. Made from what its manifest says: a plugin draws nothing here itself. */
export function PluginPage({ plugin: one, manager, back }: { plugin: PluginInfo; manager: Manager; back(): void }) {
  const { id, name, description, does, types } = one;
  const { state, control, error, run } = useSwitch(one, manager);
  const top = useRef<HTMLButtonElement>(null);
  useEffect(() => top.current!.focus({ preventScroll: true }), []);
  const previews = previewsBy(one);
  const missing = missingOf(one);
  const programs = programsOf(one);
  const keeps = one.exports.filter(({ kept }) => kept !== undefined);
  const services = usedOf(one).filter(({ yours, needsKey }) => yours || needsKey);
  const leave = () => { back(); focusOn(rowOf(id)); };
  return (
    <div className="plugins plugpage">
      <button className="lk back" ref={top} onClick={leave}><Icon name="chev" />Plugins</button>
      <div className="plug"><div><h2>{name}</h2><span className="state">{state}</span></div>{control}</div>
      <p>{description}</p>
      {error && <p className="err" role="alert">{error}</p>}
      {missing.length > 0 && <p>Not installed on this computer: {missing.join(", ")}. What needs {missing.length > 1 ? "them" : "it"} does not work, all else does.</p>}
      {programs.length > 0 && <section aria-label="Programs"><h3>Programs</h3>{programs.map((program) => <Program key={program.name} program={program} run={run} />)}</section>}
      {types.length > 0 ? <section aria-label="Kinds of links"><h3>Kinds of links</h3>
        {types.map(({ id: type, name, shows, on }) => <Tick key={type} on={on} set={(on) => void run("set", { type: { id: type, on } })} says={shows}>{name}</Tick>)}
        {previews && <Tick on={previews.page!.agents} set={(agents) => void run("set", { want: { name: previews.name, agents } })} says="An agent can put words of your project into an address, and its site gets them before you see it">Also load other links from agents</Tick>}
      </section> : <ul>{does.map((one) => <li key={one}>{one}</li>)}</ul>}
      {keeps.length > 0 && <section aria-label="Automatic export"><h3>Automatic export</h3>
        <p>Writes one file for each canvas to the project folder, and again soon after a change. Switching it off takes the files away. Each project also has its own switch, under This project.</p>
        {keeps.map(({ id: format, name, kept }) => <Tick key={format} on={kept!} set={(on) => void run("set", { keep: { id: format, on } })}>{name}</Tick>)}
      </section>}
      {services.length > 0 && <section aria-label="Services"><h3>Services</h3>{services.map((want) => <Service key={want.name} want={want} run={run} />)}</section>}
      <section aria-label="About"><About of={one} /></section>
      <section aria-label="Delete"><Delete name={name} run={() => run("remove").then((went) => { if (went) back(); return went; })} /></section>
    </div>
  );
}

function Available({ offer: one, call, error }: { offer: PluginOffer; call: Call; error?: string }) {
  const [busy, setBusy] = useState(false);
  const install = () => { setBusy(true); void call(`${one.id}/install`, undefined, one.id).then((went) => { if (went) focusOn(rowOf(one.id)); }).finally(() => setBusy(false)); };
  return (
    <Row name={one.name} about={one.description} error={error} control={<button className="chip" id={rowOf(one.id)} disabled={busy} aria-label={`Install ${one.name}`} onClick={install}>Install</button>}>
      <About of={one} />
    </Row>
  );
}

type Choosing = { on: boolean; set: (on: boolean) => void };
const Tick = ({ on, set, says, children }: Choosing & { says?: ReactNode; children: ReactNode }) => (
  <label className="tick"><input type="checkbox" checked={on} onChange={() => set(!on)} /><span>{children}{says && <small>{says}</small>}</span></label>
);

/** A program that can be installed here, or was. Wanderful says where it comes from, in its own words. */
function Program({ program: { name, own, from }, run }: { program: NonNullable<PluginWant["program"]>; run: (path: string, body: unknown) => Promise<boolean> }) {
  const [busy, setBusy] = useState<string>();
  const press = (path: string, says: string) => { setBusy(says); void run(`program/${path}`, { name }).finally(() => setBusy(undefined)); };
  return (
    <div className="prog">
      <p><b>{name}</b>{own !== undefined ? ` ${own}, installed by Wanderful` : ""}
        {from && <small>{own === undefined ? <>The package <code>{from.package}</code> from PyPI, the public library of Python programs. About {from.megabytes} MB, and 100 MB more the first time. It is only for Wanderful, and runs with your own rights, so install it only if you trust it.</> : <>From the package <code>{from.package}</code> on PyPI. When it stops working, a newer one often helps.</>}</small>}</p>
      <div className="acts">
        {from && <button className="chip" disabled={!!busy} aria-label={`${own === undefined ? "Install" : "Update"} ${name}`} onClick={() => press("install", own === undefined ? "Installing… This can take a minute" : "Updating…")}>{own === undefined ? "Install" : "Update"}</button>}
        {own !== undefined && <button className="chip" disabled={!!busy} aria-label={`Remove ${name}`} onClick={() => press("remove", "Removing…")}>Remove</button>}
        {busy && <span role="status"><i className="spin" />{busy}</span>}
      </div>
    </div>
  );
}

function Service({ want: { name, why, address, needsKey, hasKey }, run }: { want: PluginWant; run: (path: string, body: unknown) => Promise<boolean> }) {
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const key = String(data.get("key") ?? "");
    void run("set", { want: { name, address: String(data.get("address")), ...(key ? { key } : {}) } });
  };
  return (
    <form onSubmit={save}>
      <p>{why}</p>
      <input name="address" key={address} defaultValue={address} placeholder="https://…" aria-label={`Address for: ${why}`} autoComplete="off" spellCheck={false} />
      {needsKey && <input name="key" type="password" placeholder={hasKey ? "Key is saved" : "Key"} aria-label={`Key for: ${why}`} autoComplete="off" />}
      <button className="chip">Save</button>
    </form>
  );
}

/** `what`: what the user looks for. Either kind can be installed. */
export function OtherFolder({ what, call, fail }: { what: "plugin" | "provider"; call: Call; fail: (error: unknown) => void }) {
  const [folder, setFolder] = useState("");
  return (
    <>
      <p>Only from somebody you trust as much as yourself: once it is on, the programs that it names run with your own rights.</p>
      <form onSubmit={(event) => { event.preventDefault(); if (folder.trim()) void call("add", { folder }).then((done) => done && setFolder("")); }}>
        <input name="folder" value={folder} onChange={(event) => setFolder(event.target.value)} placeholder={`Folder of a ${what}`} aria-label={`Folder of a ${what}`} autoComplete="off" spellCheck={false} />
        {HERE && <button type="button" className="chip" onClick={() => void post<{ path?: string }>("pick-folder").then(({ path }) => path && setFolder(path), fail)}>Choose…</button>}
        <button className="chip" disabled={!folder.trim()}>Install</button>
      </form>
    </>
  );
}
