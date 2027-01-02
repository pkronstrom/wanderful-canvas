import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectedTool, Connection, ConnectionsState, FoundProgram } from "../shared.ts";
import { get, messageOf, post } from "./api.ts";
import { Icon, Row } from "./parts.tsx";

/** Gives whether it worked. */
type Send = (path: string, body: unknown) => Promise<boolean>;
type Key = { name: string; value: string };
const filledIn = (keys: Key[]) => Object.fromEntries(keys.filter(({ name, value }) => name.trim() || value).map(({ name, value }) => [name.trim(), value]));

/** Servers whose tools agents may use, on this computer and online. `shown`: the section is on the screen. */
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
const ONLINE: Record<Connection["now"], string> = { off: "Connects when it is needed", starting: "Connecting", running: "Connected" };

function One({ one, send }: { one: Connection; send: Send }) {
  const [asking, setAsking] = useState<"remove" | "keys">();
  const { id, name, tools, online, signIn } = one;
  const on = tools.filter((tool) => tool.on).length;
  const changed = tools.filter((tool) => tool.changed).length;
  const set = (some: readonly ConnectedTool[], on: boolean) => void send("switch", { id, tools: Object.fromEntries(some.map(({ name, hash }) => [name, hash])), on });
  return (
    <Row name={name} about={one.says} first={!on} error={signIn === "needed" && !one.keys.length ? undefined : one.problem}
      state={[tools.length ? `${on} of ${tools.length} tools on` : undefined, changed ? `${changed} changed` : undefined, signIn === "needed" ? "Needs a sign-in" : (online ? ONLINE : NOW)[one.now]].filter(Boolean).join(" · ")}>
      {signIn === "needed" && <SignIn id={id} name={name} />}
      {tools.map((tool) => <Tool key={tool.name} tool={tool} set={(on) => set([tool], on)} />)}
      {!tools.length && one.now === "running" && <p>It has no tools.</p>}
      {one.left > 0 && <small>{one.left === 1 ? "One more tool" : `${one.left} more tools`} cannot be used here.</small>}
      <div className="acts">
        {tools.length > 1 && (on < tools.length ? <button className="chip" onClick={() => set(tools, true)}>Switch all on</button> : <button className="chip" onClick={() => set(tools, false)}>Switch all off</button>)}
        <button className="chip" disabled={one.now === "starting"} onClick={() => void send("look", { id })}>Look for new tools</button>
        <button className="chip" onClick={() => setAsking("keys")}>{online ? "Token…" : "Keys…"}</button>
        <button className="chip bad" onClick={() => setAsking("remove")}>Remove…</button>
      </div>
      {asking === "remove" && (
        <div className="consent" role="group" aria-label={`Remove ${name}?`}>
          <b>Remove {name}?</b>
          <p>{online ? "Its sign-in or token" : "It is stopped, and its keys"} and what you always allowed are forgotten.</p>
          <div className="acts"><button className="chip bad" onClick={() => void send("remove", { id })}>Remove</button><button className="chip" autoFocus onClick={() => setAsking(undefined)}>Cancel</button></div>
        </div>
      )}
      {asking === "keys" && <NewKeys one={one} send={send} close={() => setAsking(undefined)} />}
    </Row>
  );
}

/** First where it leads, then the way there: a browser opens a page by itself only right after a click. */
function SignIn({ id, name }: { id: string; name: string }) {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const begin = async () => {
    setBusy(true);
    setError(undefined);
    await post<{ url: string }>("connections/sign-in", { id }).then(({ url }) => setUrl(url), (error) => setError(messageOf(error)));
    setBusy(false);
  };
  return (
    <>
      <p>{url ? <><a className="chip pri" href={url} target="_blank" rel="noopener noreferrer">Open the sign-in page</a> It is at {new URL(url).host}</> : <button className="chip pri" disabled={busy} onClick={() => void begin()}>Sign in to {name}</button>}</p>
      {error && <p className="err" role="alert">{error}</p>}
    </>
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

const Token = ({ keys, set }: { keys: Key[]; set(keys: Key[]): void }) => (
  <input type="password" value={keys[0]?.value ?? ""} onChange={(event) => set(event.target.value ? [{ name: "TOKEN", value: event.target.value.trim() }] : [])} placeholder="Token, if you were given one" aria-label="Token" autoComplete="off" />
);

function NewKeys({ one, send, close }: { one: Connection; send: Send; close(): void }) {
  const [keys, setKeys] = useState<Key[]>(() => (one.online ? [] : one.keys.map((name) => ({ name, value: "" }))));
  return (
    <form className="cadd" onSubmit={async (event) => { event.preventDefault(); if (await send("keys", { id: one.id, keys: filledIn(keys) })) close(); }}>
      <p>{one.online ? "This takes the place of the sign-in or token that it has now. Only this server gets it." : `Write all values again. ${one.name} then starts anew with these, and keeps no others.`}</p>
      {one.online ? <Token keys={keys} set={setKeys} /> : <Keys keys={keys} set={setKeys} />}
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
  const online = /^\s*https?:/i.test(line);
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
      <input className="mono" value={line} disabled={busy || !!found} onChange={(event) => { setLine(event.target.value); if (online !== /^\s*https?:/i.test(event.target.value)) setKeys([]); }} placeholder="Command, such as npx -y some-server, or https:// address" aria-label="Command or address" autoComplete="off" autoCapitalize="off" spellCheck={false} required />
      {!found && (online ? <><Token keys={keys} set={setKeys} /><small>Without one, you can sign in afterwards if the server asks for it.</small></> : <Keys keys={keys} set={setKeys} />)}
      {!found && <div className="acts"><button className="chip pri" disabled={busy || !name.trim() || !line.trim()}>Continue</button></div>}
      {found && (
        <div className="consent" ref={question} tabIndex={-1} role="group" aria-label={`Add ${name}?`}>
          <b>{found.online ? "Wanderful will connect to:" : "This will run on your computer:"}</b>
          <code>{found.says}</code>
          <p>{found.online ? "It gets what agents send with its tools, and what it answers goes to the model. Add only what you trust." : "It runs with your own rights, so it can read and change all that you can, and use the network. Wanderful does not limit it. Add only what you trust."}</p>
          {keys.length > 0 && <p>It gets: {found.online ? "the token" : Object.keys(filledIn(keys)).join(", ")}</p>}
          <div className="acts"><button type="button" className="chip pri" disabled={busy} onClick={() => void add()}>{found.online ? "Add and connect" : "Add and start"}</button><button type="button" className="chip" disabled={busy} onClick={() => setFound(undefined)}>Back</button></div>
        </div>
      )}
    </form>
  );
}
