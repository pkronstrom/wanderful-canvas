import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectedTool, Connection, ConnectionsState, FoundProgram } from "../shared.ts";
import { get, messageOf, post } from "./api.ts";
import { Icon, Row } from "./parts.tsx";

/** Gives whether it worked. */
type Send = (path: string, body: unknown) => Promise<boolean>;
type Key = { name: string; value: string };
const filledIn = (keys: Key[]) => Object.fromEntries(keys.filter(({ name, value }) => name.trim() || value).map(({ name, value }) => [name.trim(), value]));

/** Servers whose tools agents may use. `shown`: the section is on the screen. */
export function ConnectionSettings({ shown }: { shown: boolean }) {
  const [state, setState] = useState<ConnectionsState>();
  const [error, setError] = useState<string>();
  const look = useCallback(() => get<ConnectionsState>("connections").then(setState, (error) => setError(messageOf(error))), []);
  // A server starts, stops and changes its tools without a word to this page.
  useEffect(() => {
    if (!shown) return;
    void look();
    const timer = setInterval(look, 2000);
    return () => clearInterval(timer);
  }, [shown, look]);
  const send: Send = (path, body) => {
    setError(undefined);
    return post<ConnectionsState>(`connections/${path}`, body).then((next) => { setState(next); return true; }, (error) => { setError(messageOf(error)); void look(); return false; });
  };
  return (
    <div className="plugins">
      <h2>Connections</h2>
      <p>Give agents tools from other programs, such as a calendar or a database. This works with servers that speak MCP. Agents get only the tools that you switch on, and ask before each use.</p>
      {(error ?? state?.trouble) && <p className="err" role="alert">{error ?? state?.trouble}</p>}
      {state?.connections.map((one) => <One key={one.id} one={one} send={send} />)}
      {state && !state.trouble && <Add send={send} fail={(error) => setError(error === undefined ? undefined : messageOf(error))} />}
    </div>
  );
}

const NOW: Record<Connection["now"], string> = { off: "Starts when it is needed", starting: "Starting", running: "Running" };

function One({ one, send }: { one: Connection; send: Send }) {
  const [asking, setAsking] = useState<"remove" | "keys">();
  const { id, name, tools } = one;
  const on = tools.filter((tool) => tool.on).length;
  const changed = tools.filter((tool) => tool.changed).length;
  const set = (some: readonly ConnectedTool[], on: boolean) => void send("switch", { id, tools: Object.fromEntries(some.map(({ name, hash }) => [name, hash])), on });
  return (
    <Row name={name} about={one.says} first={!on} error={one.problem}
      state={[tools.length ? `${on} of ${tools.length} tools on` : undefined, changed ? `${changed} changed` : undefined, NOW[one.now]].filter(Boolean).join(" · ")}>
      {tools.map((tool) => <Tool key={tool.name} tool={tool} set={(on) => set([tool], on)} />)}
      {!tools.length && one.now === "running" && <p>It has no tools.</p>}
      {one.left > 0 && <small>{one.left === 1 ? "One more tool" : `${one.left} more tools`} cannot be used here.</small>}
      <div className="acts">
        {tools.length > 1 && (on < tools.length ? <button className="chip" onClick={() => set(tools, true)}>Switch all on</button> : <button className="chip" onClick={() => set(tools, false)}>Switch all off</button>)}
        <button className="chip" disabled={one.now === "starting"} onClick={() => void send("look", { id })}>Look for new tools</button>
        <button className="chip" onClick={() => setAsking("keys")}>Keys…</button>
        <button className="chip bad" onClick={() => setAsking("remove")}>Remove…</button>
      </div>
      {asking === "remove" && (
        <div className="consent" role="group" aria-label={`Remove ${name}?`}>
          <b>Remove {name}?</b>
          <p>It is stopped, and its keys and what you always allowed are forgotten.</p>
          <div className="acts"><button className="chip bad" onClick={() => void send("remove", { id })}>Remove</button><button className="chip" autoFocus onClick={() => setAsking(undefined)}>Cancel</button></div>
        </div>
      )}
      {asking === "keys" && <NewKeys one={one} send={send} close={() => setAsking(undefined)} />}
    </Row>
  );
}

const CLAIMS = { reads: "It says that it only reads", destroys: "It says that it can delete or overwrite" };

/** All that a tool says stands here before it is switched on, because agents read the same. */
function Tool({ tool, set }: { tool: ConnectedTool; set(on: boolean): void }) {
  const { name, title, about, claims, takes, on, changed } = tool;
  return (
    <div className="ctool">
      <label className="tick"><input type="checkbox" checked={on} onChange={() => set(!on)} />
        <span><b>{title ?? name}</b>{changed && <em>Changed since you switched it on</em>}{title && <small>{name}</small>}{about && <small className="says">{about}</small>}{claims && <small>{CLAIMS[claims]}</small>}</span>
      </label>
      {takes.length > 0 && <details><summary>What it gets</summary><dl>{takes.map((one) => <div key={one.name}><dt>{one.name}{!one.needed && " (optional)"}</dt><dd>{one.about}</dd></div>)}</dl></details>}
    </div>
  );
}

/** Names and values that only the server gets. What is saved is never shown again. */
function Keys({ keys, set }: { keys: Key[]; set(keys: Key[]): void }) {
  const change = (at: number, more: Partial<Key>) => set(keys.map((one, index) => (index === at ? { ...one, ...more } : one)));
  return (
    <>
      {keys.map(({ name, value }, at) => (
        <div className="ckey" key={at}>
          <input value={name} onChange={(event) => change(at, { name: event.target.value })} placeholder="NAME" aria-label="Name of the key" autoComplete="off" autoCapitalize="off" spellCheck={false} />
          <input type="password" value={value} onChange={(event) => change(at, { value: event.target.value })} placeholder="Value" aria-label={`Value of ${name || "the key"}`} autoComplete="off" />
          <button type="button" className="ib" onClick={() => set(keys.filter((_, index) => index !== at))} aria-label="Take this key away" title="Take away"><Icon name="close" /></button>
        </div>
      ))}
      <button type="button" className="chip" onClick={() => set([...keys, { name: "", value: "" }])}>Add a key</button>
    </>
  );
}

function NewKeys({ one, send, close }: { one: Connection; send: Send; close(): void }) {
  const [keys, setKeys] = useState<Key[]>(() => one.keys.map((name) => ({ name, value: "" })));
  return (
    <form className="cadd" onSubmit={async (event) => { event.preventDefault(); if (await send("keys", { id: one.id, keys: filledIn(keys) })) close(); }}>
      <p>Write all values again. {one.name} then starts anew with these, and keeps no others.</p>
      <Keys keys={keys} set={setKeys} />
      <div className="acts"><button className="chip pri">Save</button><button type="button" className="chip" onClick={close}>Cancel</button></div>
    </form>
  );
}

/** First what would run, then a yes to exactly that. */
function Add({ send, fail }: { send: Send; fail(error: unknown): void }) {
  const [name, setName] = useState("");
  const [line, setLine] = useState("");
  const [keys, setKeys] = useState<Key[]>([]);
  const [found, setFound] = useState<FoundProgram>();
  const [busy, setBusy] = useState(false);
  const question = useRef<HTMLDivElement>(null);
  // Not its button: the same Enter, held too long, would say yes.
  useEffect(() => question.current?.focus(), [found]);
  const look = async () => {
    setBusy(true);
    fail(undefined);
    await post<FoundProgram>("connections/find", { line }).then(setFound, fail);
    setBusy(false);
  };
  const add = async () => {
    setBusy(true);
    const done = await send("add", { name, line, shown: found!.words, keys: filledIn(keys) });
    setBusy(false);
    setFound(undefined);
    if (done) setName(""), setLine(""), setKeys([]);
  };
  return (
    <form className="cadd" onSubmit={(event) => { event.preventDefault(); if (!found) void look(); }}>
      <h3>Add a server</h3>
      <input value={name} disabled={busy || !!found} onChange={(event) => setName(event.target.value)} placeholder="Name, such as Calendar" aria-label="Name" autoComplete="off" maxLength={40} required />
      <input className="mono" value={line} disabled={busy || !!found} onChange={(event) => setLine(event.target.value)} placeholder="Command, such as npx -y some-server" aria-label="Command" autoComplete="off" autoCapitalize="off" spellCheck={false} required />
      {!found && <Keys keys={keys} set={setKeys} />}
      {!found && <div className="acts"><button className="chip pri" disabled={busy || !name.trim() || !line.trim()}>Continue</button></div>}
      {found && (
        <div className="consent" ref={question} tabIndex={-1} role="group" aria-label={`Add ${name}?`}>
          <b>This will run on your computer:</b>
          <code>{found.says}</code>
          <p>It runs with your own rights, so it can read and change all that you can, and use the network. Wanderful does not limit it. Add only what you trust.</p>
          {Object.keys(filledIn(keys)).length > 0 && <p>It gets: {Object.keys(filledIn(keys)).join(", ")}</p>}
          <div className="acts"><button type="button" className="chip pri" disabled={busy} onClick={() => void add()}>Add and start</button><button type="button" className="chip" disabled={busy} onClick={() => setFound(undefined)}>Back</button></div>
        </div>
      )}
    </form>
  );
}
