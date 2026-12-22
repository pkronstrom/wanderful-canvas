import { type FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Exchange, ModelsState, ProjectInfo, ProjectListItem, Snapshot } from "../shared.ts";
import { follow, get, post, SignedOut } from "./api.ts";
import { type Decide, Icon, Parts } from "./parts.tsx";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const projectInAddress = () => new URLSearchParams(location.hash.slice(1)).get("project");
const Gone = () => <main className="hin"><h1>Wanderful was restarted</h1><p>Run <code>wanderful</code> again to open this page.</p></main>;

function App() {
  const [project, setProject] = useState(projectInAddress);
  useEffect(() => {
    const changed = () => setProject(projectInAddress());
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  return project ? <ProjectView key={project} id={project} /> : <Home />;
}

const day = (time: number) => {
  const date = new Date(time);
  return date.toDateString() === new Date().toDateString() ? "Today" : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

function Home() {
  const [projects, setProjects] = useState<ProjectListItem[]>();
  const [path, setPath] = useState("");
  const [error, setError] = useState<string>();
  const [gone, setGone] = useState(false);
  const fail = (error: unknown) => (error instanceof SignedOut ? setGone(true) : setError(messageOf(error)));
  useEffect(() => {
    document.title = "Wanderful";
    const load = () => get<ProjectListItem[]>("projects").then(setProjects, fail);
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, []);
  const open = async (folder: string) => {
    setError(undefined);
    try {
      location.hash = `project=${(await post<ProjectInfo>("projects", { path: folder })).id}`;
    } catch (error) {
      fail(error);
    }
  };
  const pick = () => post<{ path?: string }>("pick-folder").then(({ path }) => (path ? open(path) : undefined), fail);
  if (gone) return <Gone />;
  return (
    <main className="hin">
      <h1>Projects</h1>
      <form className="hs" onSubmit={(event) => { event.preventDefault(); void open(path); }}>
        <input value={path} onChange={(event) => setPath(event.target.value)} placeholder="~/Projects/garden" aria-label="Folder path" autoFocus />
        {path ? <button className="chip pri">Open</button> : <button type="button" className="chip pri" onClick={pick}><Icon name="folder" />Open folder</button>}
      </form>
      {error && <p className="err" role="alert">{error}</p>}
      <ul className="list">
        {projects?.map((item) => (
          <li key={item.id}>
            <button className="pj" disabled={item.missing} onClick={() => open(item.path)}>
              <Icon name="folder" />
              <span className="pn"><b>{item.name}</b><small>{item.path}</small></span>
              <span className="ps">{item.missing ? "Folder not found" : item.status === "asking" ? "Needs your answer" : item.status === "working" ? <><i className="spin" />Working</> : ""}</span>
              <span className="pw">{day(item.openedAt)}</span>
            </button>
          </li>
        ))}
        {projects?.length === 0 && <li className="none">Open a folder to start. It becomes a project.</li>}
      </ul>
    </main>
  );
}

function ProjectView({ id }: { id: string }) {
  const [view, setView] = useState<Snapshot>();
  const [link, setLink] = useState<"ok" | "lost" | "signed-out">("ok");
  const [error, setError] = useState<string>();
  const [models, setModels] = useState<ModelsState>();
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);

  const fail = useCallback((error: unknown) => (error instanceof SignedOut ? setLink("signed-out") : setError(messageOf(error))), []);
  const loadModels = useCallback(() => get<ModelsState>("models").then(setModels, fail), [fail]);
  useEffect(() => {
    const stop = new AbortController();
    void loadModels();
    post<{ conversation: string }>(`projects/${id}/open`).then(({ conversation }) =>
      follow(`projects/${id}/conversation/${conversation}/live`, (event) => {
        if (event.type === "snapshot") setView(event);
        else if (event.type === "conversation") setView((old) => old && { ...old, conversation: event.conversation });
        else if (event.type === "exchange")
          setView((old) => {
            if (!old) return old;
            const known = old.exchanges.some((item) => item.id === event.exchange.id);
            return { ...old, exchanges: known ? old.exchanges.map((item) => (item.id === event.exchange.id ? event.exchange : item)) : [...old.exchanges, event.exchange] };
          });
      }, setLink, stop.signal), fail);
    return () => stop.abort();
  }, [id, loadModels, fail]);
  useEffect(() => void (document.title = view ? `${view.project.name} · Wanderful` : "Wanderful"), [view?.project.name]);

  if (link === "signed-out") return <Gone />;
  if (!view) return <main className="hin">{error ? <><p className="err" role="alert">{error}</p><a href="#">Projects</a></> : <p>Opening…</p>}</main>;

  const { conversation, exchanges } = view;
  const act = async (path: string, body?: unknown): Promise<boolean> => {
    setBusy(true);
    setError(undefined);
    try {
      await post(path, body);
      return true;
    } catch (error) {
      fail(error);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const here = (what: string, body?: unknown) => act(`projects/${id}/conversation/${conversation.id}/${what}`, body);
  const decide: Decide = (tool, allow, forConversation) => void here("decide", { action: tool.ask!.action, key: tool.ask!.key, allow, forConversation });
  const last = exchanges.at(-1);
  const working = exchanges.some((item) => ["running", "waiting", "held", "queued"].includes(item.state));
  const { model } = conversation;

  return (
    <div className="page">
      <header id="bar">
        <a href="#">Projects</a><Icon name="chev" /><b title={view.project.path}>{view.project.name}</b>
        {models && models.models.length > 0 && (
          <select aria-label="Model" value={model ? `${model.provider}/${model.modelId}` : ""} disabled={busy}
            onChange={(event) => {
              const [provider, ...rest] = event.target.value.split("/");
              void here("model", { provider, modelId: rest.join("/") });
            }}>
            <option value="" disabled>Pick a model</option>
            {[...new Set(models.models.map((item) => item.provider))].map((provider) => (
              <optgroup key={provider} label={{ openai: "OpenAI", anthropic: "Claude", local: "Local" }[provider] ?? provider}>
                {models.models.filter((item) => item.provider === provider).map((item) => <option key={item.modelId} value={`${provider}/${item.modelId}`}>{item.name}</option>)}
              </optgroup>
            ))}
          </select>
        )}
        <button onClick={() => setSettings(!settings)} aria-expanded={settings}>Sign-ins</button>
      </header>
      {link === "lost" && <p className="note" role="status">Not connected. Trying again…</p>}
      {(settings || models?.models.length === 0) && <SignIns state={models} setState={setModels} reload={loadModels} close={models?.models.length ? () => setSettings(false) : undefined} />}
      {conversation.commands.map((item) => (
        <div className="note" key={item.id}>
          <span>{item.locks ? "Still running from before the restart. File changes wait for it: " : "Still running: "}<code>{item.command}</code></span>
          <button className="chip" onClick={() => act(`projects/${id}/command/${item.id}`, { what: "end" })}>End it</button>
          <button className="chip" onClick={() => act(`projects/${id}/command/${item.id}`, { what: "release" })}>Leave it running</button>
        </div>
      ))}
      {conversation.instructionsChanged && <div className="note"><span>The project's instruction file has changed since this conversation started.</span><button className="chip" onClick={() => here("instructions")}>Use the new one</button></div>}
      <Transcript exchanges={exchanges}>
        {(item) => <ExchangeView key={item.id} item={item} isLast={item === last} busy={busy} decide={decide} here={here} />}
      </Transcript>
      {error && <p className="err foot" role="alert">{error}</p>}
      {conversation.allowChanges && <div className="note foot"><span>File changes are allowed in this conversation.</span><button className="chip" onClick={() => here("allow-changes")}>Ask again</button></div>}
      <Composer key={conversation.id} draftKey={`draft:${conversation.id}`} working={working} canAsk={!!model}
        ask={(question, questionId) => here("ask", { id: questionId, question })} stop={() => here("stop")} />
    </div>
  );
}

/** Stays at the newest words while the reader is at the bottom, and keeps still when they scrolled up. */
function Transcript({ exchanges, children }: { exchanges: Exchange[]; children: (item: Exchange) => React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [exchanges]);
  return (
    <main className="rs" ref={box} onScroll={({ currentTarget: el }) => void (atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40)}>
      <div className="col">
        {exchanges.length === 0 && <p className="empty">Ask something about this project. The agent can read its files. It asks you before it changes a file or runs a command.</p>}
        {exchanges.map(children)}
      </div>
    </main>
  );
}

function ExchangeView({ item, isLast, busy, decide, here }: { item: Exchange; isLast: boolean; busy: boolean; decide: Decide; here: (what: string, body?: unknown) => Promise<boolean> }) {
  return (
    <article className="ck">
      <h2 className="q">{item.question}</h2>
      <Parts parts={item.parts} decide={decide} busy={busy} />
      {item.state === "queued" && <p className="st">Waiting for its turn</p>}
      {item.state === "running" && <p className="st" role="status"><i className="spin" />Working</p>}
      {item.state === "stopped" && <p className="st">{item.error ?? "Stopped"}</p>}
      {item.state === "held" && (
        <section className="askbox">
          <h3>This was cut off when Wanderful closed</h3>
          <p>It may have partly run, and it will not be repeated by itself. The agent is told this if you continue.</p>
          <div className="acts"><button className="chip pri" disabled={busy} onClick={() => here("go-on", { go: true })}>Continue</button><button className="chip" disabled={busy} onClick={() => here("go-on", { go: false })}>End here</button></div>
        </section>
      )}
      {item.state === "failed" && <div className="acts"><p className="err" role="alert">{item.error}</p>{isLast && <button className="chip" disabled={busy} onClick={() => here("again")}>Try again</button>}</div>}
      {item.tokens && <p className="tok">{item.tokens.fresh.toLocaleString()} new, {item.tokens.reused.toLocaleString()} reused, {item.tokens.output.toLocaleString()} written tokens</p>}
    </article>
  );
}

function Composer({ draftKey, working, canAsk, ask, stop }: { draftKey: string; working: boolean; canAsk: boolean; ask: (question: string, id: string) => Promise<boolean>; stop: () => void }) {
  const [text, setText] = useState(() => localStorage.getItem(draftKey) ?? "");
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  /** The same words keep the same id until they are taken, so a retry after a lost reply is not a second question. */
  const pending = useRef<{ text: string; id: string }>(undefined);
  useLayoutEffect(() => {
    localStorage.setItem(draftKey, text);
    if (!box.current) return;
    box.current.style.height = "auto";
    box.current.style.height = `${Math.min(box.current.scrollHeight + 2, 220)}px`;
  }, [text, draftKey]);
  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!text.trim() || sending || !canAsk) return;
    if (pending.current?.text !== text) pending.current = { text, id: crypto.randomUUID() };
    setSending(true);
    if (await ask(text, pending.current.id)) {
      pending.current = undefined;
      setText((now) => (now === text ? "" : now));
    }
    setSending(false);
    box.current?.focus();
  };
  return (
    <form className="cp" onSubmit={send}>
      <textarea ref={box} rows={1} value={text} autoFocus aria-label="Question" placeholder={canAsk ? (working ? "Ask next" : "Ask") : "Pick a model first"}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
      {working && <button type="button" className="go stop" onClick={stop} aria-label="Stop" title="Stop"><Icon name="stop" /></button>}
      <button className="go" aria-label="Send" title="Send" disabled={!text.trim() || sending || !canAsk}><Icon name="send" /></button>
    </form>
  );
}

function SignIns({ state, setState, reload, close }: { state?: ModelsState; setState: (state: ModelsState) => void; reload: () => void; close?: () => void }) {
  const [error, setError] = useState<string>();
  const [url, setUrl] = useState<string>();
  const pending = !!state?.signIn.pending;
  useEffect(() => {
    if (!pending && !url) return;
    const timer = setInterval(reload, 1500);
    return () => clearInterval(timer);
  }, [pending, url, reload]);
  useEffect(() => {
    if (state?.signIn.openai === "plan" || state?.signIn.failed) setUrl(undefined);
  }, [state?.signIn.openai, state?.signIn.failed]);
  const send = (path: string, body?: unknown) => {
    setError(undefined);
    return post<ModelsState>(path, body).then((next) => { setState(next); return true; }, (error) => { setError(messageOf(error)); return false; });
  };
  const field = (path: string, name: string, placeholder: string, secret: boolean) => (
    <form onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (await send(path, { [name]: String(new FormData(form).get(name)) })) form.reset();
    }}>
      <input name={name} type={secret ? "password" : "text"} placeholder={placeholder} aria-label={placeholder} autoComplete="off" required />
      <button className="chip">{secret ? "Save" : "Connect"}</button>
    </form>
  );
  const signIn = state?.signIn ?? {};
  const out = (who: string) => <button className="chip" onClick={() => send(`sign-in/${who}/out`)}>Sign out</button>;
  const address = url ?? signIn.pending?.url;
  return (
    <section className="signs" aria-label="Sign-ins">
      <header><h2>Sign-ins</h2>{close && <button className="ib" onClick={close} aria-label="Close"><Icon name="close" /></button>}</header>
      <div><h3>OpenAI</h3>{signIn.openai ? <p>{signIn.openai === "plan" ? "Signed in with ChatGPT" : "Using an API key"} {out("openai")}</p> : <>
        {address ? <p><a className="chip pri" href={address} target="_blank" rel="noopener noreferrer">Open the ChatGPT sign-in page</a></p>
          : <p><button className="chip pri" onClick={() => { setError(undefined); post<{ url: string }>("sign-in/openai/plan").then(({ url }) => setUrl(url), (error) => setError(messageOf(error))); }}>Sign in with ChatGPT</button></p>}
        {field("sign-in/openai/key", "key", "Or an OpenAI API key", true)}</>}</div>
      <div><h3>Claude</h3>{signIn.anthropic ? <p>Using an API key {out("anthropic")}</p> : field("sign-in/anthropic/key", "key", "Anthropic API key", true)}</div>
      <div><h3>Local models</h3>{signIn.local ? <p><code>{signIn.local.address}</code> {out("local")}</p> : field("sign-in/local", "address", "http://127.0.0.1:8899/v1", false)}{signIn.local?.error && <p className="err">{signIn.local.error}</p>}</div>
      {(error ?? signIn.failed) && <p className="err" role="alert">{error ?? signIn.failed}</p>}
    </section>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
