import { type Dispatch, type ReactNode, type SetStateAction, useState } from "react";
import type { ModelsState, ProviderSignIn } from "../shared.ts";
import { messageOf, post } from "./api.ts";
import { Row } from "./parts.tsx";

export const Gone = () => <main className="hin"><h1>This page has an old key</h1><p>Run <code>wanderful</code> again to open this page.</p></main>;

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
export function Accounts({ state: { signIn }, setState }: { state: ModelsState; setState: SetState }) {
  const { error, send } = useSend(setState);
  const out = (who: string, name: string) => <button className="chip" aria-label={`Sign out of ${name}`} onClick={() => void send(`sign-in/${who}/out`)}>Sign out</button>;
  const how = ({ in: signedIn, browser, unchecked }: ProviderSignIn) => (signedIn === "browser" ? browser?.done : unchecked ? "API key, not checked" : "API key");
  return (
    <>
      {error && <p className="err" role="alert">{error}</p>}
      {signIn.providers.filter((one) => one.in).map((one) => (
        <Row key={one.id} name={one.name} state={how(one)}>
          {one.unchecked && <p>{one.name} could not be asked if the key is right.</p>}{one.note && <p>{one.note}</p>}{out(one.id, one.name)}
        </Row>
      ))}
      {signIn.local && <Row name="My server" state={signIn.local.error ? "Does not answer" : "Connected"} error={signIn.local.error} about={signIn.local.address}>{out("local", "my server")}</Row>}
    </>
  );
}

/** Everyone who is not connected yet. Nobody is: then the usual ones are open. `children`: other ways to add one. */
export function Connect({ state: { signIn }, setState, children }: { state: ModelsState; setState: SetState; children?: ReactNode }) {
  const { error, setError, send } = useSend(setState);
  const start = (provider: string) => {
    setError(undefined);
    post<{ url: string }>(`sign-in/${provider}/browser`).then(({ url }) => {
      setState((old) => old && { ...old, signIn: { ...old.signIn, pending: { provider, url }, failed: undefined } });
    }, (error) => setError(messageOf(error)));
  };
  const fresh = !signIn.local && !signIn.providers.some((one) => one.in);
  return (
    <>
      {(error ?? signIn.failed) && <p className="err" role="alert">{error ?? signIn.failed}</p>}
      {signIn.providers.filter((one) => !one.in).map(({ id, name, usual, browser, keyPage, note }) => {
        const address = signIn.pending?.provider === id && signIn.pending.url;
        return (
          <Row key={id} name={name} state={browser ? "Sign in, or API key" : "API key"} first={fresh && !!usual}>
            {browser && <p>{address ? <a className="chip pri" href={address} target="_blank" rel="noopener noreferrer">Open the sign-in page</a> : <button className="chip pri" onClick={() => start(id)}>{browser.button}</button>}</p>}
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
