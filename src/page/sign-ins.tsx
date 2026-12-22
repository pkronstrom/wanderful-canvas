import { useEffect, useState } from "react";
import type { ModelsState } from "../shared.ts";
import { messageOf, post } from "./api.ts";
import { Icon } from "./parts.tsx";

export const Gone = () => <main className="hin"><h1>Wanderful was restarted</h1><p>Run <code>wanderful</code> again to open this page.</p></main>;

export function SignIns({ state, setState, reload, close }: { state?: ModelsState; setState: (state: ModelsState) => void; reload: () => void; close?: () => void }) {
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
