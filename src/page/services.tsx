import { createContext, type FormEvent, useContext, useEffect, useRef, useState } from "react";
import type { ServiceInfo, ServicesState } from "../shared.ts";
import { get, messageOf, post } from "./api.ts";
import { Icon } from "./parts.tsx";

/** What turns sound into text, for the boxes, and the way to where it is chosen. */
export const ServicesContext = createContext<{ services?: ServicesState; choose(): void }>({ choose: () => {} });
/** The one that is in use, when it can be. */
export function useService(): { service?: ServiceInfo; choose(): void } {
  const { services, choose } = useContext(ServicesContext);
  return { service: services?.services.find((one) => one.chosen && one.allowed), choose };
}

/** What an hour costs, in as few digits as say it. */
const money = (price: number) => (price ? `$${price.toFixed(2)}` : "nothing");
/** Where the sound goes, and what it costs. "Stays on this Mac" is only said of this Mac. */
export function goesTo({ where, host, price }: ServiceInfo): string {
  if (where === "mac") return "Stays on this Mac";
  const cost = price === undefined ? "Its price is not known here" : `About ${money(price)} for an hour of sound`;
  return where === "home" ? `The sound goes to ${host} in your own network, where others could listen in` : `The sound goes to ${host}. ${cost}`;
}

type Call = (path: string, body: unknown) => Promise<boolean>;
/** The try of one service: running, what was heard, what went wrong, or that another program may be there. */
type Tried = { id: string; state: "trying" } | { id: string; state: "works"; says: string; times: boolean } | { id: string; state: "failed" | "other"; says: string };

/** The menu for what turns sound into text. */
export function SoundServices({ state, set, first }: { state?: ServicesState; set: (state: ServicesState) => void; /** It was opened for this. */ first: boolean }) {
  const [error, setError] = useState<string>();
  const [tried, setTried] = useState<Tried>();
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => void get<ServicesState>("services/look").then(set, (error) => setError(messageOf(error))), []);
  useEffect(() => { if (first && state) top.current?.scrollIntoView({ block: "start" }); }, [first, !state]);
  const call: Call = async (path, body) => {
    setError(undefined);
    try {
      set(await post<ServicesState>(`services/${path}`, body));
      return true;
    } catch (error) {
      setError(messageOf(error));
      return false;
    }
  };
  const tryIt = async (id: string) => {
    setTried({ id, state: "trying" });
    try {
      const said = await post<{ heard?: string; times?: boolean; other?: string }>("services/try", { id });
      setTried(said.heard !== undefined ? { id, state: "works", says: said.heard, times: said.times === true } : { id, state: "other", says: said.other! });
      set(await get<ServicesState>("services/look"));
    } catch (error) {
      setTried({ id, state: "failed", says: messageOf(error) });
    }
  };
  return (
    <div className="sounds">
      <h3 ref={top}>Sound to text</h3>
      <p>Choose what writes down what is said in podcasts, videos and your recordings. It works only when you press Transcribe in a box.</p>
      {error && <p className="err" role="alert">{error}</p>}
      {state && !state.ffmpeg && <p className="err" role="status">The program ffmpeg is not installed on this computer. It is needed to cut sound into parts. Get it with “brew install ffmpeg”, or from ffmpeg.org.</p>}
      {state?.services.map((one) => <Service key={one.id} one={one} tried={tried?.id === one.id ? tried : undefined} call={call} tryIt={() => void tryIt(one.id)} />)}
      {state?.broken.map(({ file, why }) => <section key={file}><b>{file}</b><small>Not working. {why}</small></section>)}
      {state && <Own state={state} call={call} />}
    </div>
  );
}

function Service({ one, tried, call, tryIt }: { one: ServiceInfo; tried?: Tried; call: Call; tryIt: () => void }) {
  const { id, name, asks, line, missing, answers, needsKey, hasKey, allowed, chosen } = one;
  const inUse = allowed && chosen;
  const use = async (key?: string) => { if (await call("use", { id, asks, key })) tryIt(); };
  const there = missing ? (answers === "yes" ? "It is running" : `${missing} is not installed on this computer`) : answers === "yes" ? "It is running" : line ? "Found on this Mac" : "";
  return (
    <section className="has" aria-label={name}>
      <div className="svc">
        <span><b>{name}</b>{inUse && <em>In use</em>}<small>{[goesTo(one), there].filter(Boolean).join(". ")}.</small></span>
        {!inUse && (!needsKey || hasKey) && <button className="chip" disabled={!!missing && answers !== "yes"} aria-label={`Use ${name}`} onClick={() => void use()}>Use</button>}
        {one.own && <button className="ib" onClick={() => void call("remove", { id })} aria-label={`Remove ${name}`} title="Remove this service"><Icon name="trash" /></button>}
      </div>
      {line && !missing && <details className="cmdline"><summary title="The whole command, started with your own rights when it is needed"><code>{line}</code></summary></details>}
      {chosen && !allowed && <p className="err">It was changed since you chose it. Look at it, and press Use again.</p>}
      {!inUse && needsKey && !hasKey && <Key name={name} page={one.keys} use={use} />}
      {inUse && <div className="acts">
        <button className="chip" disabled={tried?.state === "trying"} onClick={tryIt}>Try it</button>
        <button className="chip" onClick={() => void call("forget", { id })}>Stop using it</button>
        {one.hours !== undefined && <Hours key={one.hours} one={one} call={call} />}
      </div>}
      {tried && <p className={tried.state === "failed" || tried.state === "other" ? "err" : "tried"} role="status">
        {tried.state === "trying" ? "Trying it with five seconds of sound. The first time can take a minute…" : tried.state === "works" ? `It works. It heard: “${tried.says}”${tried.times ? "" : " It does not say when something is said, so a text has a time only every five minutes."}` : tried.says}
        {tried.state === "other" && <> <button className="lk" onClick={() => void call("trust", { id }).then((done) => done && tryIt())}>It is {name}, use it</button></>}
      </p>}
    </section>
  );
}

function Key({ name, page, use }: { name: string; page?: string; use: (key: string) => Promise<void> }) {
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const key = String(new FormData(form).get("key") ?? "").trim();
    if (key) void use(key).then(() => form.reset());
  };
  return <form onSubmit={save}>
    <input name="key" type="password" placeholder="Key" aria-label={`Key for ${name}`} autoComplete="off" />
    <button className="chip">Add key and use</button>
    {page && <a href={page} target="_blank" rel="noopener noreferrer">Get a key</a>}
  </form>;
}

/** The limit for a month. It is kept when the field is left. */
function Hours({ one: { id, name, hours, used = 0, price }, call }: { one: ServiceInfo; call: Call }) {
  return <label className="hours">At most <input type="number" min="0" max="1000" step="any" defaultValue={hours} aria-label={`Hours of sound in a month for ${name}`}
    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
    onBlur={(event) => { const next = event.target.valueAsNumber; if (Number.isFinite(next) && next !== hours) void call("limit", { id, hours: next }); }} /> hours a month{price ? `, about ${money(price * hours!)}` : ""}. Used: {used < 0.05 ? "almost none" : used.toFixed(1)}</label>;
}

function Own({ state: { sample, folder }, call }: { state: ServicesState; call: Call }) {
  const [text, setText] = useState(sample);
  return (
    <details><summary>My own…</summary>
      <p>A few lines about a server or a service that speaks like OpenAI. They are kept in {folder}.</p>
      <form className="own" onSubmit={(event) => { event.preventDefault(); void call("add", { text }).then((done) => done && setText(sample)); }}>
        <textarea value={text} onChange={(event) => setText(event.target.value)} aria-label="My own service" spellCheck={false} rows={14} />
        <button className="chip">Add</button>
      </form>
    </details>
  );
}
