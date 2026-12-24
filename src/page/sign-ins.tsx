import { type Dispatch, type ReactNode, type SetStateAction, useEffect, useState } from "react";
import type { ModelInfo, ModelsState, ProviderSignIn } from "../shared.ts";
import { enter, hasPassword, messageOf, post } from "./api.ts";
import { Row } from "./parts.tsx";

/** For somebody without the key, or with an old one. */
export function Gone() {
  const [password, setPassword] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => void hasPassword().then(setPassword, () => setPassword(false)), []);
  if (password === undefined) return null;
  if (!password) return <main className="hin"><h1>This page has an old key</h1><p>Run <code>wanderful</code> again to open this page.</p></main>;
  return (
    <main className="hin">
      <h1>Wanderful</h1>
      <form className="hs" onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError(undefined);
        enter(String(new FormData(event.currentTarget).get("password"))).catch((error) => { setError(messageOf(error)); setBusy(false); });
      }}>
        {/* Password managers keep a password under a name. */}
        <input name="username" defaultValue="wanderful" autoComplete="username" readOnly hidden />
        <input name="password" type="password" placeholder="Password" aria-label="Password" autoComplete="current-password" autoFocus required />
        <button className="chip pri" disabled={busy}>Sign in</button>
      </form>
      {error && <p className="err" role="alert">{error}</p>}
    </main>
  );
}

type SetState = Dispatch<SetStateAction<ModelsState | undefined>>;
type Send = (path: string, body?: unknown) => Promise<boolean>;
function useSend(setState: SetState) {
  const [error, setError] = useState<string>();
  const send: Send = (path, body) => {
    setError(undefined);
    return post<ModelsState>(path, body).then((next) => { setState(next); return true; }, (error) => { setError(messageOf(error)); return false; });
  };
  return { error, setError, send };
}
/** `keyPage`: where a key comes from. An address needs none. */
function Field({ send, path, name, placeholder, label = placeholder, keyPage }: { send: Send; path: string; name: string; placeholder: string; label?: string; keyPage?: string }) {
  return (
    <form onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (await send(path, { [name]: String(new FormData(form).get(name)) })) form.reset();
    }}>
      <input name={name} type={keyPage ? "password" : "text"} placeholder={placeholder} aria-label={label} autoComplete="off" required />
      <button className="chip">{keyPage ? "Save" : "Connect"}</button>
      {keyPage && <a href={keyPage} target="_blank" rel="noopener noreferrer">Get a key</a>}
    </form>
  );
}

/** The accounts and the local server that are connected, each as one row. */
export function Accounts({ state: { signIn, picked, models }, setState }: { state: ModelsState; setState: SetState }) {
  const { error, send } = useSend(setState);
  const out = (who: string, name: string) => <button className="chip" aria-label={`Sign out of ${name}`} onClick={() => void send(`sign-in/${who}/out`)}>Sign out</button>;
  const how = ({ in: signedIn, browser, unchecked }: ProviderSignIn) => (signedIn === "browser" ? browser?.done : unchecked ? "API key, not checked" : "API key");
  return (
    <>
      {error && <p className="err" role="alert">{error}</p>}
      {signIn.providers.filter((one) => one.in).map((one) => (
        <Row key={one.id} name={one.name} state={[how(one), ...(picked[one.id] ? [`${picked[one.id]!.length} models`] : [])].join(" · ")}>
          {picked[one.id] && <Picks provider={one.id} name={one.name} ids={picked[one.id]!} models={models} pick={(ids) => void send("picked", { provider: one.id, ids })} />}
          {one.unchecked && <p>{one.name} could not be asked if the key is right.</p>}{one.note && <p>{one.note}</p>}{out(one.id, one.name)}
        </Row>
      ))}
      {signIn.local && <Row name="My server" state={signIn.local.error ? "Does not answer" : "Connected"} error={signIn.local.error} about={signIn.local.address}>{out("local", "my server")}</Row>}
    </>
  );
}

const FOUND = 40;
/** The models of a long list that the user wants to see elsewhere. Without words to look for: those that are picked. */
function Picks({ provider, name, ids, models, pick }: { provider: string; name: string; ids: string[]; models: ModelInfo[]; pick(ids: string[]): void }) {
  const [words, setWords] = useState("");
  // One that is taken off stays in sight until the row is closed, for a change of mind.
  const [first] = useState(ids);
  const all = models.filter((model) => model.provider === provider);
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const found = wanted.length ? all.filter(({ modelId, name }) => wanted.every((word) => `${modelId} ${name}`.toLowerCase().includes(word))).map(({ modelId }) => modelId) : [...new Set([...first, ...ids])];
  return (
    <div className="picks" role="group" aria-label={`Models of ${name}`}>
      <input type="search" value={words} onChange={(event) => setWords(event.target.value)} placeholder={`Search ${all.length} models`} aria-label={`Search the models of ${name}`} autoComplete="off" spellCheck={false} />
      <div>
        {found.slice(0, FOUND).map((id) => {
          const model = all.find(({ modelId }) => modelId === id);
          const on = ids.includes(id);
          return <label className="tick" key={id}><input type="checkbox" checked={on} onChange={() => pick(on ? ids.filter((one) => one !== id) : [...ids, id])} /><span>{model?.name ?? id}<small className={model ? undefined : "err"}>{model ? model.says : "Not there any more"}</small></span></label>;
        })}
        {!found.length && <small>{wanted.length ? "No model has these words." : "None is picked, so none is offered."}</small>}
        {found.length > FOUND && <small>{found.length - FOUND} more. Add a word.</small>}
      </div>
    </div>
  );
}

/** Everyone who is not connected yet. Nobody is: then the usual ones are open. `children`: other ways to add one. */
export function Connect({ state: { signIn }, setState, children }: { state: ModelsState; setState: SetState; children?: ReactNode }) {
  const { error, setError, send } = useSend(setState);
  const start = (provider: string) => {
    setError(undefined);
    post<{ url: string; code?: string; paste?: boolean }>(`sign-in/${provider}/browser`).then(({ url, code, paste }) => {
      setState((old) => old && { ...old, signIn: { ...old.signIn, pending: { provider, url, code, paste }, failed: undefined } });
    }, (error) => setError(messageOf(error)));
  };
  const fresh = !signIn.local && !signIn.providers.some((one) => one.in);
  return (
    <>
      {(error ?? signIn.failed) && <p className="err" role="alert">{error ?? signIn.failed}</p>}
      {signIn.providers.filter((one) => !one.in).map(({ id, name, usual, browser, keyPage, note }) => {
        const pending = signIn.pending?.provider === id ? signIn.pending : undefined;
        return (
          <Row key={id} name={name} state={browser ? "Sign in, or API key" : "API key"} first={fresh && !!usual}>
            {browser && <p>{pending ? <><a className="chip pri" href={pending.url} target="_blank" rel="noopener noreferrer">Open the sign-in page</a>{pending.code && <> The code is <b>{pending.code}</b></>}</> : <button className="chip pri" onClick={() => start(id)}>{browser.button}</button>}</p>}
            {pending?.paste && <><Field send={send} path={`sign-in/${id}/paste`} name="address" placeholder="http://127.0.0.1…" label="Address of the page that does not open" /><small>After you sign in, the browser shows a page that does not open. That is right here: copy its whole address, and paste it above.</small></>}
            <Field send={send} path={`sign-in/${id}/key`} name="key" placeholder={browser ? "Or an API key" : "API key"} label={`${name} API key`} keyPage={keyPage} />
            {note && <small>{note}</small>}
          </Row>
        );
      })}
      {!signIn.local && <Row name="My server" state="Address"><Field send={send} path="sign-in/local" name="address" placeholder="http://127.0.0.1:8080/v1" label="Address of the model server" /><small>On this computer or in your own network, in the form of OpenAI.</small></Row>}
      {children}
    </>
  );
}
