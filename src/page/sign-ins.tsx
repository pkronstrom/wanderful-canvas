import { type Dispatch, type SetStateAction, useState } from "react";
import type { ModelsState } from "../shared.ts";
import { messageOf, post } from "./api.ts";
import { Icon } from "./parts.tsx";

export const Gone = () => <main className="hin"><h1>This page has an old key</h1><p>Run <code>wanderful</code> again to open this page.</p></main>;

export function SignIns({ state, setState }: { state: ModelsState; setState: Dispatch<SetStateAction<ModelsState | undefined>> }) {
  const [error, setError] = useState<string>();
  const start = () => {
    setError(undefined);
    post<{ url: string }>("sign-in/openai/plan").then((pending) => {
      setState((old) => old && { ...old, signIn: { ...old.signIn, pending, failed: undefined } });
    }, (error) => setError(messageOf(error)));
  };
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
  const { signIn } = state;
  const out = (who: string) => <button className="chip" onClick={() => send(`sign-in/${who}/out`)}>Sign out</button>;
  const address = signIn.pending?.url;
  return (
    <section className="signs" aria-label="Sign-ins">
      <h2>Sign-ins</h2>
      <div><h3>OpenAI</h3>{signIn.openai ? <p className="in"><Icon name="check" /><span>{signIn.openai === "plan" ? "Signed in with ChatGPT" : "Using an API key"}</span>{out("openai")}</p> : <>
        {address ? <p><a className="chip pri" href={address} target="_blank" rel="noopener noreferrer">Open the ChatGPT sign-in page</a></p>
          : <p><button className="chip pri" onClick={start}>Sign in with ChatGPT</button></p>}
        {field("sign-in/openai/key", "key", "Or an OpenAI API key", true)}</>}</div>
      <div><h3>Claude</h3>{signIn.anthropic ? <p className="in"><Icon name="check" /><span>Using an API key</span>{out("anthropic")}</p> : field("sign-in/anthropic/key", "key", "Anthropic API key", true)}</div>
      <div><h3>Local models</h3>{signIn.local ? <p className="in">{!signIn.local.error && <Icon name="check" />}<code>{signIn.local.address}</code>{out("local")}</p> : field("sign-in/local", "address", "http://127.0.0.1:8899/v1", false)}{signIn.local?.error && <p className="err">{signIn.local.error}</p>}</div>
      {(error ?? signIn.failed) && <p className="err" role="alert">{error ?? signIn.failed}</p>}
    </section>
  );
}
