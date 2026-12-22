import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LiveEvent, MapState, ModelsState, NodeLayout } from "../shared.ts";
import { follow, get, messageOf, post, SignedOut } from "./api.ts";
import { type Commands, CommandsContext } from "./commands.ts";
import { MapView } from "./map.tsx";
import { nameOf, statusOf } from "./model.ts";
import { Icon } from "./parts.tsx";
import { PassageAsk } from "./passage.tsx";
import { Reader } from "./reader.tsx";
import { Gone, SignIns } from "./sign-ins.tsx";

const PAGE = crypto.randomUUID();
const put = <T extends { id: string }>(list: T[], items: T[]): T[] => {
  const next = new Map(items.map((item) => [item.id, item]));
  const known = list.map((item) => {
    const changed = next.get(item.id);
    next.delete(item.id);
    return changed ?? item;
  });
  return [...known, ...next.values()];
};

function apply(state: MapState | undefined, event: LiveEvent): MapState | undefined {
  if (event.type === "snapshot") return event;
  if (!state) return state;
  switch (event.type) {
    case "conversation": return { ...state, conversations: put(state.conversations, [event.conversation]) };
    case "exchange": return { ...state, exchanges: put(state.exchanges, [event.exchange]) };
    case "commands": return { ...state, commands: event.commands };
    case "layout": return event.by === PAGE ? state : { ...state, layout: put(state.layout, event.nodes) };
    default: return state;
  }
}

/** A change to the map, and how to take it back. Never a question or anything an agent did. */
type Step = { back: () => void; forth: () => void };
type Toast = { text: string; label?: string; run?: () => void };

export function ProjectView({ id }: { id: string }) {
  const [state, setState] = useState<MapState>();
  const [link, setLink] = useState<"ok" | "lost" | "signed-out">("ok");
  const [error, setError] = useState<string>();
  const [models, setModels] = useState<ModelsState>();
  const [settings, setSettings] = useState(false);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<Toast>();
  const [reader, setReader] = useState<{ id: string; exchange?: string }>();
  const [chosen, setChosen] = useState(() => localStorage.getItem(`active:${id}`) ?? "");
  const [goal, setGoal] = useState<{ id: string }>();
  const [past, setPast] = useState<{ done: Step[]; undone: Step[] }>({ done: [], undone: [] });
  const [look, setLook] = useState<{ context: boolean; colours: boolean }>(() => ({ context: true, colours: true, ...JSON.parse(localStorage.getItem("look") ?? "{}") }));
  useEffect(() => localStorage.setItem("look", JSON.stringify(look)), [look]);

  const fail = useCallback((error: unknown) => (error instanceof SignedOut ? setLink("signed-out") : setError(messageOf(error))), []);
  const loadModels = useCallback(() => get<ModelsState>("models").then(setModels, fail), [fail]);
  useEffect(() => {
    const stop = new AbortController();
    void loadModels();
    post(`projects/${id}/open`).then(
      () => follow(`projects/${id}/live`, (event) => setState((old) => apply(old, event)), setLink, stop.signal),
      fail,
    );
    return () => stop.abort();
  }, [id, loadModels, fail]);

  const visible = state?.conversations.filter((item) => !item.removed) ?? [];
  const current = visible.find((item) => item.id === chosen) ?? visible[0];
  const active = current?.id ?? "";
  const shownReader = reader && visible.some((item) => item.id === reader.id) ? reader : undefined;
  useEffect(() => {
    if (active) localStorage.setItem(`active:${id}`, active);
  }, [active, id]);
  useEffect(() => void (document.title = state ? `${state.project.name} · Wanderful` : "Wanderful"), [state?.project.name]);

  const [front, setFront] = useState<string>();
  const now = useRef({ state, active, past, front, reader: shownReader });
  now.current = { state, active, past, front, reader: shownReader };

  const act = useMemo<Commands>(() => {
    const send = async (path: string, body?: unknown): Promise<boolean> => {
      setError(undefined);
      try {
        await post(`projects/${id}/${path}`, body);
        return true;
      } catch (error) {
        fail(error);
        return false;
      }
    };
    const to = (conversation: string, what: string, body?: unknown) => send(`conversation/${conversation}/${what}`, body);
    const remember = (step: Step) => setPast(({ done }) => ({ done: [...done.slice(-99), step], undone: [] }));
    const select = (conversation: string) => {
      setChosen(conversation);
      if (now.current.reader) setReader({ id: conversation });
      else setGoal({ id: conversation });
    };
    const lay = (nodes: NodeLayout[], front: string | undefined) => {
      setFront(front);
      setState((old) => old && { ...old, layout: put(old.layout, nodes) });
      void send("layout", { by: PAGE, nodes });
    };
    const arrange: Commands["arrange"] = (nodes, { silent, front } = {}) => {
      const frontBefore = now.current.front;
      const known = new Map(now.current.state?.layout.map((node) => [node.id, node]));
      const before = nodes.map((node) => known.get(node.id) ?? { id: node.id });
      lay(nodes, front);
      if (!silent) remember({ back: () => lay(before, frontBefore), forth: () => lay(nodes, front) });
    };
    const rename = (conversation: string, name: string) => {
      const before = now.current.state?.conversations.find((item) => item.id === conversation)?.name;
      void to(conversation, "name", { name });
      if (before) remember({ back: () => void to(conversation, "name", { name: before }), forth: () => void to(conversation, "name", { name }) });
    };
    const restore = (ids: string[]) => void send("restore", { ids });
    const remove = async (conversation: string) => {
      setError(undefined);
      try {
        const { removed } = await post<{ removed: string[] }>(`projects/${id}/conversation/${conversation}/remove`);
        const step = { back: () => restore(removed), forth: () => void to(conversation, "remove") };
        remember(step);
        setToast({
          text: removed.length > 1 ? `Removed ${removed.length} conversations` : "Removed from the map",
          label: "Undo",
          run: () => {
            restore(removed);
            setPast(({ done, undone }) => ({ done: done.filter((item) => item !== step), undone }));
          },
        });
      } catch (error) {
        fail(error);
      }
    };
    return {
      ask: (conversation, question, questionId) => to(conversation, "ask", { id: questionId, question }),
      branch: async (branch, at) => {
        const node: NodeLayout = { id: branch.id, ...at, open: true };
        // The place comes first, so the branch appears where its draft was.
        if (at) setState((old) => old && { ...old, layout: put(old.layout, [node]) });
        if (!(await send("branch", branch))) return false;
        if (at) void send("layout", { by: PAGE, nodes: [node] });
        select(branch.id);
        return true;
      },
      again: (conversation) => void to(conversation, "again"),
      decide: (conversation, action, key, allow, forConversation) => void to(conversation, "decide", { action, key, allow, forConversation }),
      goOn: (conversation, go) => void to(conversation, "go-on", { go }),
      stop: (conversation) => void to(conversation, "stop"),
      askAgain: (conversation) => void to(conversation, "allow-changes"),
      useNewInstructions: (conversation) => void to(conversation, "instructions"),
      setModel: (conversation, model) => void to(conversation, "model", model),
      rename,
      remove: (conversation) => void remove(conversation),
      restore,
      arrange,
      select,
      openReader: (conversation, exchange) => {
        setChosen(conversation);
        setReader({ id: conversation, exchange });
      },
    };
  }, [id, fail]);

  const step = useCallback((from: "done" | "undone") => {
    const { past } = now.current;
    const last = past[from].at(-1);
    if (!last) return;
    const other = from === "done" ? "undone" : "done";
    setPast({ ...past, [from]: past[from].slice(0, -1), [other]: [...past[other], last] });
    if (from === "done") last.back();
    else last.forth();
  }, []);
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest?.("input, textarea, select")) return;
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      step(event.shiftKey ? "undone" : "done");
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [step]);

  // What the user is looking at counts as seen.
  const unseen = current?.unread;
  useEffect(() => {
    const look = () => void (unseen && !document.hidden && post(`projects/${id}/conversation/${active}/seen`).catch(() => {}));
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [unseen, active, id]);

  // Say when another conversation has something new.
  const kinds = useRef<Map<string, string>>(undefined);
  useEffect(() => {
    if (!state) return;
    const before = kinds.current;
    kinds.current = new Map(state.conversations.map((item) => [item.id, statusOf(item, state.exchanges.filter((one) => one.conversationId === item.id)).kind]));
    if (!before) return;
    for (const item of state.conversations) {
      const kind = kinds.current.get(item.id);
      if (item.id === active || item.removed || kind === before.get(item.id) || (kind !== "asking" && kind !== "new" && kind !== "failed")) continue;
      const what = { asking: "needs your answer", new: "has answered", failed: "has failed" }[kind];
      setToast({ text: `“${nameOf(item)}” ${what}`, label: "Show", run: () => act.select(item.id) });
    }
  }, [state, active, act]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 8000);
    return () => clearTimeout(timer);
  }, [toast]);

  if (link === "signed-out") return <Gone />;
  if (!state) return <main className="hin">{error ? <><p className="err" role="alert">{error}</p><a href="#">Projects</a></> : <p>Opening…</p>}</main>;

  const removed = state.conversations.filter((item) => item.removed);
  const asking = visible.filter((item) => item.id !== active && statusOf(item, state.exchanges.filter((one) => one.conversationId === item.id)).kind === "asking");
  const model = current?.model;
  return (
    <CommandsContext value={act}>
      <div className="page">
        <header id="bar">
          <a href="#">Projects</a><Icon name="chev" /><b title={state.project.path}>{state.project.name}</b>
          {asking.length > 0 && <button className="asks" onClick={() => act.select(asking[0]!.id)}>{asking.length === 1 ? "1 needs your answer" : `${asking.length} need your answer`}</button>}
          {current && models && models.models.length > 0 && (
            <select aria-label={`Model for ${nameOf(current)}`} title={`Model for “${nameOf(current)}”`} value={model ? `${model.provider}/${model.modelId}` : ""}
              onChange={(event) => {
                const [provider, ...rest] = event.target.value.split("/");
                act.setModel(current.id, { provider: provider!, modelId: rest.join("/") });
              }}>
              <option value="" disabled>Pick a model</option>
              {[...new Set(models.models.map((item) => item.provider))].map((provider) => (
                <optgroup key={provider} label={{ openai: "OpenAI", anthropic: "Claude", local: "Local" }[provider] ?? provider}>
                  {models.models.filter((item) => item.provider === provider).map((item) => <option key={item.modelId} value={`${provider}/${item.modelId}`}>{item.name}</option>)}
                </optgroup>
              ))}
            </select>
          )}
          <button onClick={() => setMenu(!menu)} aria-expanded={menu}>View</button>
          <button onClick={() => setSettings(!settings)} aria-expanded={settings}>Sign-ins</button>
        </header>
        {menu && (
          <div className="menu" onKeyDown={(event) => { if (event.key === "Escape") setMenu(false); }}>
            <label><input type="checkbox" name="context" autoFocus checked={look.context} onChange={() => setLook({ ...look, context: !look.context })} />Show what the agent knows</label>
            <label><input type="checkbox" name="colours" checked={look.colours} onChange={() => setLook({ ...look, colours: !look.colours })} />Colour branches</label>
            {removed.length > 0 && <h2>Removed</h2>}
            {removed.map((item) => <div key={item.id}><span>{nameOf(item)}</span><button className="chip" onClick={() => act.restore([item.id])}>Restore</button></div>)}
          </div>
        )}
        {link === "lost" && <p className="note" role="status">Not connected. Trying again…</p>}
        {(settings || models?.models.length === 0) && <SignIns state={models} setState={setModels} reload={loadModels} close={models?.models.length ? () => setSettings(false) : undefined} />}
        {state.commands.map((item) => (
          <div className="note" key={item.id}>
            <span>{item.locks ? "Still running from before the restart. File changes wait for it: " : "Still running: "}<code>{item.command}</code></span>
            <button className="chip" onClick={() => post(`projects/${id}/command/${item.id}`, { what: "end" }).catch(fail)}>End it</button>
            <button className="chip" onClick={() => post(`projects/${id}/command/${item.id}`, { what: "release" }).catch(fail)}>Leave it running</button>
          </div>
        ))}
        {error && <div className="note" role="alert"><span className="err">{error}</span><button className="ib" onClick={() => setError(undefined)} aria-label="Dismiss"><Icon name="close" /></button></div>}
        <main className="body">
          <MapView state={state} active={active} setActive={setChosen} goal={goal} front={front} covered={!!shownReader} showContext={look.context} colours={look.colours}
            history={{ undo: past.done.length ? () => step("done") : undefined, redo: past.undone.length ? () => step("undone") : undefined }} />
          {shownReader && <Reader key={shownReader.id} state={state} id={shownReader.id} exchange={shownReader.exchange} close={() => { setGoal({ id: shownReader.id }); setReader(undefined); }} />}
          <div className="toasts" role="status">
            {toast && <div className="toast"><span>{toast.text}</span>{toast.run && <button onClick={() => { toast.run!(); setToast(undefined); }}>{toast.label}</button>}</div>}
          </div>
        </main>
        <PassageAsk />
        <GoTo select={act.select} />
      </div>
    </CommandsContext>
  );
}

/** Marked passages are part of an answer's text, so their clicks are caught here. */
function GoTo({ select }: { select: (id: string) => void }) {
  useEffect(() => {
    const go = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== "Enter") return;
      const id = (event.target as Element).closest?.<HTMLElement>("mark[data-goto]")?.dataset.goto;
      if (id && getSelection()?.isCollapsed !== false) select(id);
    };
    document.addEventListener("click", go);
    document.addEventListener("keydown", go);
    return () => {
      document.removeEventListener("click", go);
      document.removeEventListener("keydown", go);
    };
  }, [select]);
  return null;
}
