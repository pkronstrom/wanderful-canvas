import { type Dispatch, type SetStateAction, useState } from "react";
import type { ModelsState, ProviderSignIn } from "../shared.ts";
import { messageOf, post } from "./api.ts";
import { Icon } from "./parts.tsx";

export const Gone = () => <main className="hin"><h1>This page has an old key</h1><p>Run <code>wanderful</code> again to open this page.</p></main>;

export function SignIns({ state, setState }: { state: ModelsState; setState: Dispatch<SetStateAction<ModelsState | undefined>> }) {
  const [error, setError] = useState<string>();
  /** The one picked from the list of others. It shows its fields until the user is signed in there. */
  const [added, setAdded] = useState<string>();
  const start = (provider: string) => {
    setError(undefined);
    post<{ url: string }>(`sign-in/${provider}/browser`).then(({ url }) => {
      setState((old) => old && { ...old, signIn: { ...old.signIn, pending: { provider, url }, failed: undefined } });
    }, (error) => setError(messageOf(error)));
  };
  const send = (path: string, body?: unknown) => {
    setError(undefined);
    return post<ModelsState>(path, body).then((next) => { setState(next); return true; }, (error) => { setError(messageOf(error)); return false; });
  };
  /** `keyPage`: where a key comes from. An address needs none. */
  const field = (path: string, name: string, placeholder: string, label = placeholder, keyPage?: string) => (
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
  const { signIn } = state;
  const out = (who: string) => <button className="chip" onClick={() => send(`sign-in/${who}/out`)}>Sign out</button>;
  const how = ({ id, name, browser, keyPage, note, in: signedIn, unchecked }: ProviderSignIn) => {
    if (signedIn) {
      const words = signedIn === "browser" ? browser?.done : unchecked ? `Using an API key. ${name} could not be asked if it is right.` : "Using an API key";
      return <p className="in">{!unchecked && <Icon name="check" />}<span>{words}</span>{out(id)}</p>;
    }
    const address = signIn.pending?.provider === id && signIn.pending.url;
    return <>
      {browser && <p>{address ? <a className="chip pri" href={address} target="_blank" rel="noopener noreferrer">Open the sign-in page</a>
        : <button className="chip pri" onClick={() => start(id)}>{browser.button}</button>}</p>}
      {field(`sign-in/${id}/key`, "key", browser ? "Or an API key" : "API key", `${name} API key`, keyPage)}
      {note && <small>{note}</small>}
    </>;
  };
  const shown = signIn.providers.filter((one) => one.usual || one.in || one.id === added);
  const others = signIn.providers.filter((one) => !shown.includes(one));
  return (
    <section className="signs" aria-label="Sign-ins">
      <h2>Sign-ins</h2>
      {shown.map((one) => <div key={one.id}><h3>{one.name}</h3>{how(one)}</div>)}
      <div><h3>Local models</h3>{signIn.local ? <p className="in">{!signIn.local.error && <Icon name="check" />}<code>{signIn.local.address}</code>{out("local")}</p> : field("sign-in/local", "address", "http://127.0.0.1:8899/v1", "Address of the model server")}{signIn.local?.error && <p className="err">{signIn.local.error}</p>}</div>
      {others.length > 0 && <div><select aria-label="Add a sign-in" value="" onChange={(event) => setAdded(event.target.value)}>
        <option value="" disabled>Add a sign-in…</option>
        {others.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
      </select></div>}
      {(error ?? signIn.failed) && <p className="err" role="alert">{error ?? signIn.failed}</p>}
    </section>
  );
}
