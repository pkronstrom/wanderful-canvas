import { type FormEvent, useEffect, useState } from "react";
import type { PluginDetail, PluginInfo, PluginOffer, PluginShelf, PluginType, PluginWant } from "../shared.ts";
import { Icon } from "./parts.tsx";
import { get, messageOf, post } from "./api.ts";
import { HERE } from "./look.ts";
import { forgetPages, hostOf } from "./plugin.tsx";
import { ServedModels } from "./served.tsx";

type Call = (path: string, body?: unknown) => Promise<boolean>;

/** Which plugins there are, and what each may do. */
export function PluginSettings({ plugins, set, loadError, children }: { plugins?: readonly PluginInfo[]; set: (all: PluginInfo[]) => void; loadError?: string; /** What stands between those that are installed and those that can be. */ children?: React.ReactNode }) {
  const [shelf, setShelf] = useState<PluginShelf>();
  const [error, setError] = useState<string>();
  const look = () => get<PluginShelf>("plugins/shelf").then(setShelf, (error) => setError(messageOf(error)));
  useEffect(() => void look(), []);
  if (loadError) return <p className="err" role="alert">{loadError}</p>;
  if (!plugins) return <p>Loading…</p>;
  const call: Call = async (path, body) => {
    setError(undefined);
    try {
      await post(`plugins/${path}`, body);
      forgetPages();
      set(await get<PluginInfo[]>("plugins"));
      await look();
      return true;
    } catch (error) {
      setError(messageOf(error));
      return false;
    }
  };
  const fresh = shelf?.offers.filter((one) => !one.installed) ?? [];
  return (
    <div className="plugins">
      <h2>Plugins</h2>
      <p>A plugin runs sealed off: no files, no web, no programs and no agents, except what you allow here.</p>
      {error && <p className="err" role="alert">{error}</p>}
      <h3>Installed</h3>
      <div className="pick">
        {plugins.map((one) => <Installed key={one.id} plugin={one} update={shelf?.offers.find(({ id, installed }) => installed && id === one.id)} call={call} />)}
        {!plugins.length && <p>There are none yet.</p>}
      </div>
      {children}
      <h3>Available</h3>
      {fresh.map((one) => <Available key={one.id} offer={one} call={call} />)}
      {shelf && !fresh.length && <p>Nothing more in {shelf.folder}</p>}
      {!!shelf?.broken.length && <><h3>Not working</h3>
        {shelf.broken.map(({ id, why, installed }) => (
          <section key={`${id} ${installed}`} className="has">{installed && <Remove name={id} run={() => void call(`${id}/remove`)} />}<b>{id}</b><small>{installed ? "Installed" : `In ${shelf.folder}`}. {why}</small>
            {installed && shelf.offers.some((one) => one.id === id) && <div className="acts"><button className="chip" onClick={() => void call(`${id}/install`)}>Install it again</button></div>}
          </section>
        ))}</>}
      <OtherFolder call={call} fail={(error) => setError(messageOf(error))} />
    </div>
  );
}

const Remove = ({ name, run }: { name: string; run: () => void }) => (
  <button className="ib bin" onClick={run} aria-label={`Remove ${name}`} title="Remove the plugin. What it made stays on your canvases"><Icon name="trash" /></button>
);

const About = ({ of: { readme, details } }: { of: { readme: string; details: PluginDetail[] } }) => (
  <details><summary>Details</summary>
    <dl>{details.map(({ name, says, code }) => <div key={name}><dt>{name}</dt><dd>{says ?? <code>{code}</code>}</dd></div>)}</dl>
    {readme && <pre>{readme}</pre>}
  </details>
);

function Installed({ plugin: one, update, call }: { plugin: PluginInfo; update?: PluginOffer; call: Call }) {
  return (
    <section className="has">
      <Remove name={one.name} run={() => void call(`${one.id}/remove`)} />
      <label className="on"><input type="checkbox" checked={one.enabled} onChange={() => void call(`${one.id}/set`, { enabled: !one.enabled })} /><span><b>{one.name}</b> {one.version}<small>{one.description} {one.does.join(". ")}.</small></span></label>
      {update && (
        <div className="news" role="group" aria-label={`Update of ${one.name}`}>
          <b>{update.version === one.version ? "The files of this version have changed" : `Version ${update.version} can be installed`}</b>
          {update.news.length ? <ul>{update.news.map((news) => <li key={news}>{news}</li>)}</ul> : <p>It asks for nothing new. What you allowed stays.</p>}
          <button className="chip" onClick={() => void call(`${one.id}/install`)}>Update</button>
        </div>
      )}
      {one.agents && (
        <div className="want">
          <label><input type="checkbox" checked={one.agents.on} disabled={!one.enabled} onChange={() => void call(`${one.id}/set`, { agents: !one.agents!.on })} />
            <span>Tell agents about its files<small>Every conversation gets these words: “{one.agents.says}”{!one.enabled && !one.agents.on && " Switching the plugin on allows this too, and you can take it off again."}</small></span></label>
        </div>
      )}
      {one.types.map((type) => <Type key={type.id} plugin={one} type={type} call={call} />)}
      {one.wants.filter(({ name }) => !one.types.some(({ uses }) => uses.includes(name))).map((want) => <Want key={want.name} id={one.id} want={want} on={one.enabled} call={call} />)}
      {one.serves && <ServedModels plugin={one.id} on={`${one.enabled} ${one.wants.map(({ on }) => on)}`} />}
      <About of={one} />
    </section>
  );
}

/** One type of link, with what it asks for below it while it is on. */
function Type({ plugin: { id, enabled, wants }, type: { id: type, name, shows, uses, on }, call }: { plugin: PluginInfo; type: PluginType; call: Call }) {
  const mine = wants.filter(({ name }) => uses.includes(name));
  const nothing = mine.length > 0 && !mine.some(({ on }) => on);
  return (
    <div className="type" role="group" aria-label={name}>
      <label><input type="checkbox" checked={on} disabled={!enabled} onChange={() => void call(`${id}/set`, { type: { id: type, on: !on } })} />
        <span><b>{name}</b><small>{shows}{enabled && on && nothing && ". Allow something below first. Until then these stay ordinary links"}{!on && ". Off, so these stay ordinary links"}</small></span></label>
      {on && mine.map((want) => <Want key={want.name} id={id} want={want} on={enabled} call={call} />)}
    </div>
  );
}

function Want({ id, want, on, call }: { id: string; want: PluginWant; on: boolean; call: Call }) {
  const { name, why, learns, address, program, sound } = want;
  const any = sound && !program;
  const says = any ? `Only when you press Transcribe or say yes to an agent. The place where the sound is learns ${learns}` : program ? (program.found ? `Runs ${program.name} on this computer, with your own rights. The web learns ${learns}` : `${program.name} is not installed on this computer. All else works without it`)
    : address ? `${hostOf(address)} learns ${learns}` : `Needs the address of a service. It learns ${learns}`;
  return (
    <div className="want">
      <label><input type="checkbox" checked={want.on} disabled={!on || !(program ? program.found : any || address)} onChange={() => void call(`${id}/set`, { want: { name, on: !want.on } })} />
        <span>{why}<small>{sound && program?.found && "Only when you press Transcribe or say yes to an agent. "}{says}</small></span></label>
      {program && <details className="cmdline"><summary title="The whole command"><code>{program.found ?? program.name} {program.line}</code></summary></details>}
      {!program && !any && <Service id={id} want={want} call={call} />}
    </div>
  );
}

function Service({ id, want: { name, why, address, needsKey, hasKey }, call }: { id: string; want: PluginWant; call: Call }) {
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const key = String(data.get("key") ?? "");
    void call(`${id}/set`, { want: { name, address: String(data.get("address")), ...(key ? { key } : {}) } });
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

function Available({ offer: one, call }: { offer: PluginOffer; call: Call }) {
  return (
    <section>
      <span><b>{one.name}</b> {one.version}</span><small>{one.description} {one.does.join(". ")}.</small>
      {one.asks.length > 0 && <><p>It will ask for:</p><ul>{one.asks.map((ask) => <li key={ask}>{ask}</li>)}</ul></>}
      {one.agents && <p>While it is on, agents are told: “{one.agents}”</p>}
      <About of={one} />
      <div className="acts"><button className="chip" aria-label={`Install ${one.name}`} onClick={() => void call(`${one.id}/install`)}>Install</button><small>It stays off until you switch it on.</small></div>
    </section>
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
