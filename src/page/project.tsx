import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentStep, Change, Frame, LiveEvent, MapState, Mark, NodeLayout, Pointed, Relation, Place, Tint } from "../shared.ts";
import { type Target, targetText } from "../ref-link.ts";
import { lockedSays, withLock } from "../lock.ts";
import { PEEK_KEY } from "./bare.ts";
import { change } from "./change.ts";
import { download, pngOf, printPage } from "./export.ts";
import { bytesOf, Conflict, follow, messageOf, post, postAgain, postFor, SignedOut, upload } from "./api.ts";
import { type Commands, CommandsContext, onlyViewing, ViewingContext } from "./commands.ts";
import { copy, referenceTo } from "./copy.ts";
import { dueOf, newsOf } from "../path.ts";
import { canOpen, HelpContext, useHelp } from "./found.tsx";
import { DueContext, ItemsContext, NoteReader, ReaderContext } from "./item.tsx";
import type { Command } from "./find.ts";
import { Jump } from "./jump.tsx";
import { GRIDS, ON_THIS_MAC } from "./look.ts";
import { MapView } from "./map.tsx";
import { keptBy, nameOf, statusOf, useStable } from "./model.ts";
import { ModelPicker, ModelsContext, ModePicker } from "./picker.tsx";
import { Icon } from "./parts.tsx";
import { PassageAsk } from "./passage.tsx";
import { Bin, EmptyBin } from "./bin.tsx";
import { PluginsContext } from "./plugin.tsx";
import { ProjectSettings } from "./place.tsx";
import { Reader } from "./reader.tsx";
import { leadsTo } from "../note-links.ts";
import { linkable, LinkedContext, mentions, named, placeOf, refInfo, RefsContext, usedOn, UsesContext } from "./refs.ts";
import { ServicesContext } from "./services.tsx";
import { QuickSettings, SECTIONS, Settings, useSettings, useSettingsShortcut } from "./settings.tsx";
import { newName, Tabs } from "./tabs.tsx";
import { Connect, Gone } from "./sign-ins.tsx";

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
    case "tabs": return { ...state, tabs: event.tabs };
    case "marks": return { ...state, marks: put(state.marks, event.marks) };
    case "badges": return { ...state, badges: event.badges };
    case "relations": return { ...state, relations: put(state.relations, event.relations) };
    case "frame": return { ...state, frames: put(state.frames, [event.frame]) };
    case "item": return { ...state, items: put(state.items, [event.item]) };
    case "commands": return { ...state, commands: event.commands };
    case "layout": return event.by === PAGE ? state : { ...state, layout: put(state.layout, event.nodes) };
    default: return state;
  }
}

/** Only what is on one canvas. */
function onTab(whole: MapState, tab: string): MapState {
  const conversations = whole.conversations.filter((one) => one.tab === tab);
  const here = new Set(conversations.map((one) => one.id));
  return { ...whole, conversations, exchanges: whole.exchanges.filter((one) => here.has(one.conversationId)), items: whole.items.filter((one) => one.tab === tab), frames: whole.frames.filter((one) => one.tab === tab), relations: whole.relations.filter((one) => one.tab === tab), marks: whole.marks.filter((one) => one.tab === tab) };
}

/** A change to the map, and how to take it back. Never a question. `agent`: what an agent did, in the calls of one answer that came after each other. */
type Step = { back: () => void; forth: () => void; agent?: AgentStep[] };
/** What is said when that is taken back, because it may not be what the user meant. */
const TOOK: Record<AgentStep["what"], (who: string, boxes: number) => string> = {
  made: (who, boxes) => `Took back ${boxes === 1 ? "the box" : `the ${boxes} boxes`} that ${who} made`,
  arranged: (who) => `Took back how ${who} arranged the canvas`,
  removed: (who, boxes) => `Put back ${boxes === 1 ? "the box" : `the ${boxes} boxes`} that ${who} removed`,
  moved: (who, boxes) => `Took back ${boxes === 1 ? "the box" : `the ${boxes} boxes`} that ${who} moved away`,
  wrote: (who) => `Took back what ${who} changed in a note`,
};
/** Chosen on purpose: nothing. */
const NOTHING = "-";
type Past = { done: Step[]; undone: Step[] };
const NO_PAST: Past = { done: [], undone: [] };
type Toast = { text: string; label?: string; run?: () => void };

export function ProjectView({ id, to }: { id: string; /** What a link points to here. A new object goes there again. */ to?: Target }) {
  /** The whole project. What is on the open canvas is `state`. */
  const [stored, setState] = useState<MapState>();
  // A reference goes by the name that its original has now.
  const boxes = useMemo(() => stored && named(stored), [stored?.items, stored?.conversations, stored?.tabs]);
  const whole = useMemo(() => stored && (boxes === stored.items ? stored : { ...stored, items: boxes! }), [stored, boxes]);
  const [wanted, setWanted] = useState(() => localStorage.getItem(`tab:${id}`) ?? "");
  const tabs = useMemo(() => whole?.tabs.filter((one) => !one.removed) ?? [], [whole?.tabs]);
  const tab = (tabs.find((one) => one.id === wanted) ?? tabs[0])?.id ?? "";
  const state = useMemo(() => whole && onTab(whole, tab), [whole, tab]);
  const now = useRef<{ state?: MapState; tab: string; active: string; past: Past; reader?: { id: string; exchange?: string } }>({ tab, active: "", past: NO_PAST });
  const [link, setLink] = useState<"ok" | "lost" | "signed-out">("ok");
  const [error, setError] = useState<string>();
  const [settings, setSettings] = useState<false | "all" | "sound" | { section: string; plugin?: string }>(false);
  const [menu, setMenu] = useState(false);
  const menuBox = useRef<HTMLDivElement>(null);
  const cog = useRef<HTMLButtonElement>(null);
  const [toast, setToast] = useState<Toast>();
  /** What an agent wants the user to look at, until they went there or closed it. */
  const [pointed, setPointed] = useState<Pointed>();
  const [reader, setReader] = useState<{ id: string; exchange?: string }>();
  /** Where the keys were when full screen opened. */
  const cameFrom = useRef<HTMLElement>(undefined);
  const [chosens, setChosens] = useState<Record<string, string>>({});
  // From before there were tabs, it was kept for the project.
  const chosen = chosens[tab] ?? localStorage.getItem(`active:${tab}`) ?? (tab === whole?.tabs[0]?.id ? localStorage.getItem(`active:${id}`) : undefined) ?? "";
  const setChosen = useCallback((value: string, on = now.current.tab) => setChosens((old) => ({ ...old, [on]: value })), []);
  /** `calm`: only when it cannot be seen at all, so the view stays as it was. */
  const [goal, setGoal] = useState<{ id: string; calm?: boolean; near?: boolean; answer?: string }>();
  const [jump, setJump] = useState(false);
  const offers = useRef<() => Command[]>(() => []);
  const [bin, setBin] = useState(false);
  /** Undo is for the canvas that is open. */
  const [pasts, setPasts] = useState<Record<string, Past>>({});
  const past = pasts[tab] ?? NO_PAST;
  const setPast = useCallback((next: Past | ((old: Past) => Past), on = now.current.tab) => setPasts((all) => ({ ...all, [on]: typeof next === "function" ? next(all[on] ?? NO_PAST) : next })), []);
  const [toldGit, setToldGit] = useState(false);
  /** It stays so in this browser, for this project, until it is switched back. */
  const [viewing, setViewing] = useState(() => localStorage.getItem(`viewing:${id}`) === "yes");
  /** The same for the bare look, but for each canvas. */
  const [bares, setBares] = useState<Record<string, boolean>>({});
  const isBare = bares[tab] ?? localStorage.getItem(`bare:${tab}`) === "yes";
  const switchBare = () => {
    localStorage.setItem(`bare:${tab}`, isBare ? "no" : "yes");
    setBares((old) => ({ ...old, [tab]: !isBare }));
  };
  const switchMode = () => {
    localStorage.setItem(`viewing:${id}`, viewing ? "no" : "yes");
    setViewing(!viewing);
    setMenu(false);
    setBin(false);
    setToast(undefined); // it may offer Undo
  };

  const fail = useCallback((error: unknown) => (error instanceof SignedOut ? setLink("signed-out") : setError(error === undefined ? undefined : messageOf(error))), []);
  const preferences = useSettings(fail);
  const { look, models, setModels, plugins } = preferences;
  const openSettings = useCallback(() => {
    if (menu) {
      // The menu entry is about to disappear. Give the dialog somewhere to return to.
      cog.current?.focus();
      setMenu(false);
    }
    setSettings("all");
  }, [menu]);
  const sound = useMemo(() => ({ services: preferences.services, choose: () => setSettings("sound") }), [preferences.services]);
  useSettingsShortcut(openSettings);
  /** One after the other, also when Undo is pressed again before the last one is through. */
  const changing = useRef<Promise<void>>(Promise.resolve());
  const took = useCallback((event: AgentStep) => {
    const send = (path: string, body?: unknown) => post(`projects/${id}/${path}`, body);
    const run = (all: Change[]) => {
      setError(undefined);
      for (const one of all) changing.current = changing.current.then(() => change(one, send)).catch((error) => fail(error instanceof Conflict ? new Error("This was changed again since then, so that step was left out.") : error));
    };
    const { what, by } = event;
    setPast(({ done }) => {
      const last = done.at(-1)?.agent;
      const joins = last?.[0]!.by === by && last[0]!.what === what;
      const agent = joins ? [...last, event] : [event];
      return { done: [...(joins ? done.slice(0, -1) : done.slice(-99)), {
        agent,
        back: () => {
          run(agent.map((one) => one.back).reverse());
          const who = now.current.state?.conversations.find((one) => one.id === event.conversation);
          setToast({ text: TOOK[what](who ? `“${nameOf(who)}”` : "an agent", agent.reduce((sum, { back }) => sum + (back.remove ?? back.restore ?? back.move?.items ?? []).length, 0)) });
        },
        forth: () => { run(agent.map((one) => one.forth)); setToast(undefined); },
      }], undone: [] };
    }, event.tab);
  }, [id, fail, setPast]);
  useEffect(() => {
    const stop = new AbortController();
    postAgain(`projects/${id}/open`).then(
      () => follow(`projects/${id}/live`, (event) => (event.type === "step" ? took(event) : event.type === "point" ? setPointed(event) : setState((old) => apply(old, event))), setLink, stop.signal),
      fail,
    );
    return () => stop.abort();
  }, [id, fail, took]);

  const visible = state?.conversations.filter((item) => !item.removed) ?? [];
  const items = useMemo(() => new Map(whole?.items.map((item) => [item.id, item])), [whole?.items]);
  const connected = state?.items.filter((item) => !item.removed && item.attached.length) ?? [];
  const waiting = [...new Set(connected.flatMap((item) => item.attached))].map((one) => [one, dueOf(connected.filter((item) => item.attached.includes(one)), one, whole!.conversations, whole!.exchanges, () => true)] as const);
  for (const { id: one } of state?.items.some((item) => item.madeBy) ? visible : []) {
    const news = newsOf(state!.items, one, whole!.conversations, whole!.exchanges);
    const has = waiting.find(([id]) => id === one);
    if (has) has[1].push(...news);
    else if (news.length) waiting.push([one, news]);
  }
  const due = useStable(new Map(waiting), JSON.stringify(waiting));
  const infos = state?.items.flatMap((item) => (item.kind === "ref" && !item.removed ? [[item.id, refInfo(whole!, item)!] as const] : [])).filter(([, info]) => info) ?? [];
  const refs = useStable(new Map(infos), JSON.stringify(infos));
  const readLink = useCallback((item: string) => void post(`projects/${id}/item/${item}/read`).catch(fail), [id, fail]);
  const help = useHelp(state?.items, plugins, preferences.setPlugins, readLink, fail);
  const used = whole ? usedOn(whole, tab) : [];
  const uses = useStable(new Map(used), JSON.stringify(used));
  // A note is saved while it is written, and only new names and links matter here.
  const could = useMemo(() => whole && linkable(whole), [whole?.items, whole?.conversations, whole?.frames, whole?.tabs]);
  const names = useStable(could, JSON.stringify(could));
  const said = useMemo(() => (whole && names ? mentions(whole, tab, names) : []), [whole?.items, names, tab]);
  const mentioned = useStable(said, JSON.stringify(said));
  const linked = useMemo(() => ({ boxes: names?.boxes ?? [], tabs: names?.tabs ?? [], frames: names?.frames ?? [], mentions: new Map(mentioned) }), [names, mentioned]);
  const chosenItem = items.get(chosen)?.tab === tab ? items.get(chosen) : undefined;
  const none = chosen === NOTHING || !!chosenItem;
  const current = none ? undefined : (visible.find((item) => item.id === chosen) ?? visible[0]);
  const active = current?.id ?? (none ? chosen : "");
  // A conversation from before the sign-in has no model yet.
  const bare = !viewing && current && !current.model ? current.id : undefined;
  const { suggested, start } = models ?? {};
  useEffect(() => {
    if (bare && suggested) void post(`projects/${id}/conversation/${bare}/model`, suggested).catch(fail);
  }, [id, bare, suggested, fail]);
  const shownNote = reader && items.has(reader.id) && canOpen(items.get(reader.id)!, plugins ?? []) && !items.get(reader.id)!.removed ? items.get(reader.id) : undefined;
  const shownReader = reader && visible.some((item) => item.id === reader.id) ? reader : undefined;
  useEffect(() => {
    if (active && tab) localStorage.setItem(`active:${tab}`, active);
  }, [active, tab]);
  useEffect(() => void (document.title = state ? `${state.project.name} · Wanderful` : "Wanderful"), [state?.project.name]);

  now.current = { state: whole, tab, active, past, reader: shownReader };

  /** The same as the server picks when nobody chose. */
  const last = whole?.conversations.findLast((one) => one.model)?.model ?? suggested;
  const firstModels = useMemo(() => ({
    models: models?.models ?? [],
    last,
    usual: (from?: string) => {
      const parent = from && whole?.exchanges.find((one) => one.id === from)?.conversationId;
      return parent ? whole?.conversations.find((one) => one.id === parent)?.model : (start ?? last);
    },
  }), [models, last, whole?.conversations, whole?.exchanges, start]);
  const goTab = useCallback((to: string) => {
    setWanted(to);
    localStorage.setItem(`tab:${id}`, to);
    setReader(undefined);
    setGoal(undefined);
  }, [id]);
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
    /** The words of a note that are being saved. A copy waits for them. */
    let writing: Promise<unknown> | undefined;
    /** What the eraser took since it was put down. */
    let swiped: { id: string; was: Mark[]; is: Mark[]; step: Step } | undefined;
    const to = (conversation: string, what: string, body?: unknown) => send(`conversation/${conversation}/${what}`, body);
    const remember = (step: Step) => setPast(({ done }) => ({ done: [...done.slice(-99), step], undone: [] }));
    const select = (conversation: string, answer?: string) => {
      const { state, tab } = now.current;
      const on = [...(state?.conversations ?? []), ...(state?.items ?? [])].find((one) => one.id === conversation)?.tab ?? tab;
      setChosen(conversation, on);
      if (on !== tab) {
        goTab(on);
        return setGoal({ id: conversation, answer });
      }
      const isItem = now.current.state?.items.some((item) => item.id === conversation);
      if (now.current.reader && !isItem) return setReader({ id: conversation, exchange: answer });
      setReader(undefined);
      setGoal({ id: conversation, answer });
    };
    const goTo = (to: Target) => {
      const found = now.current.state && placeOf(now.current.state, to);
      if (!found) return fail(new Error("What this points to is not here any more."));
      setError(undefined);
      if ("canvas" in to) goTab(found.id);
      else select(found.id, found.answer);
    };
    const showAt = (id: string) => {
      const { state, tab } = now.current;
      const box = [...(state?.items ?? []), ...(state?.conversations ?? [])].find((one) => one.id === id);
      const to = box ?? [...(state?.frames ?? []), ...(state?.relations ?? [])].find((one) => one.id === id);
      if (!to || to.removed || !state!.tabs.some((one) => one.id === to.tab && !one.removed)) return fail(new Error("What this points to is not here any more."));
      setError(undefined);
      if (box) setChosen(id, to.tab);
      if (to.tab !== tab) goTab(to.tab);
      setReader(undefined);
      setGoal({ id, near: true });
    };
    const followLink: Commands["followLink"] = (name, note, only) => {
      const { state } = now.current;
      if (!state) return;
      const { boxes, tabs } = linkable(state);
      const found = leadsTo(name, note.tab, boxes, tabs);
      if (found) return goTo({ box: found.id });
      setToast({ text: `There is no “${name}” yet`, ...(!only && { label: "Make this note", run: () => {
        document.dispatchEvent(new CustomEvent("wanderful:add", { detail: { pieces: [{ text: `# ${name}\n`, plain: true }], near: note.id } }));
      } }) });
    };
    /** Says what happened, with a button that takes back that step, also when others came after it. */
    const offerBack = (text: string, step: Step) => setToast({ text, label: "Undo", run: () => { step.back(); setPast(({ done, undone }) => ({ done: done.filter((one) => one !== step), undone })); } });
    const lay = (nodes: NodeLayout[]) => {
      setState((old) => old && { ...old, layout: put(old.layout, nodes.map((node) => withLock(old.layout.find((one) => one.id === node.id), node))) });
      void send("layout", { by: PAGE, nodes });
    };
    const arrange: Commands["arrange"] = (nodes, { silent, said, back } = {}) => {
      const known = new Map(now.current.state?.layout.map((node) => [node.id, node]));
      // Taking back a lock says so. Taking back anything else leaves a lock that came later.
      const before = nodes.map((node) => ({ ...(known.get(node.id) ?? { id: node.id }), locked: node.locked === undefined ? undefined : known.get(node.id)?.locked ?? false }));
      lay(nodes);
      if (silent) return;
      const step = { back: () => { lay(before); back?.(); }, forth: () => lay(nodes) };
      remember(step);
      if (said) offerBack(said, step);
    };
    const rename = (conversation: string, name: string) => {
      const before = now.current.state?.conversations.find((item) => item.id === conversation)?.name;
      void to(conversation, "name", { name });
      if (before) remember({ back: () => void to(conversation, "name", { name: before }), forth: () => void to(conversation, "name", { name }) });
    };
    const restore = (ids: string[]) => void send("restore", { ids });
    const isLocked = (box: string) => now.current.state?.layout.find((one) => one.id === box)?.locked === true;
    /** The conversations that stay, each with the locked one that keeps it. */
    const kept = () => keptBy(isLocked, now.current.state?.conversations ?? [], now.current.state?.exchanges ?? []);
    const stays = (box: string): boolean => {
      const why = kept().get(box) ?? (isLocked(box) ? now.current.state?.items.find((one) => one.id === box) : undefined);
      if (why) fail(new Error(lockedSays("title" in why ? why.title : nameOf(why))));
      return !!why;
    };
    const remove = async (conversation: string) => {
      if (stays(conversation)) return;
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
    /** Puts a box of a canvas on another one. */
    const boxOf = async (canvas: string, box: NodeLayout, on: string) => {
      setState((old) => old && { ...old, layout: put(old.layout, [box]) });
      if (!(await send("item", { id: box.id, tab: on, kind: "ref", text: targetText({ canvas }) }))) return false;
      return send("layout", { by: PAGE, nodes: [box] });
    };
    const unbox = (box: string) => send(`item/${box}/remove`);
    /** Takes a canvas away again that was made here, unless something came to it since. `but`: what has just left it. */
    const dropCanvas = async (canvas: string, but: ReadonlySet<string> = new Set()) => {
      const { state } = now.current;
      const has = [...(state?.items ?? []), ...(state?.conversations ?? []), ...(state?.frames ?? []), ...(state?.marks ?? [])].some((one) => one.tab === canvas && !one.removed && !but.has(one.id) && !("on" in one && one.on && but.has(one.on)));
      if (!has) await send(`tab/${canvas}/remove`);
    };
    return {
      ask: (conversation, question, questionId, items, named) => to(conversation, "ask", { id: questionId, question, items, named }),
      setMarks: async (marks, swipe) => {
        const before = marks.map((mark) => now.current.state?.marks.find((one) => one.id === mark.id) ?? { ...mark, removed: true });
        const set = async (all: Mark[]) => {
          setState((old) => old && { ...old, marks: put(old.marks, all) });
          // Undoing a long swipe can be more than the server takes at once.
          for (let at = 0; at < all.length; at += 500) if (!(await send("marks", { marks: all.slice(at, at + 500) }))) return false;
          return true;
        };
        const first = swipe && swiped?.id === swipe ? swiped : undefined;
        const [was, is] = [[...(first?.was ?? []), ...before], [...(first?.is ?? []), ...marks]];
        const step = { back: () => void set(was), forth: () => void set(is) };
        if (first) setPast(({ done, undone }) => ({ done: done.map((one) => (one === first.step ? step : one)), undone }));
        else remember(step);
        swiped = swipe ? { id: swipe, was, is, step } : undefined;
        if (await set(marks)) return true;
        // It is not stored, so it may not look as if it were. What came from the server since then stays.
        setState((old) => old && { ...old, marks: put(old.marks, before.filter((_, i) => old.marks.includes(marks[i]!))) });
        if (!swipe) setPast(({ done, undone }) => ({ done: done.filter((one) => one !== step), undone }));
        return false;
      },
      measured: (nodes) => void send("sizes", { nodes }),
      setFrame: (frame, place) => act.setFrames([frame], place ? [place] : []),
      setFrames: (frames, places = []) => {
        const { frames: all, layout } = now.current.state ?? { frames: [], layout: [] };
        const before = frames.map((frame) => all.find((one) => one.id === frame.id) ?? { ...frame, removed: true });
        const were = places.map((node) => ({ ...(layout.find((one) => one.id === node.id) ?? { id: node.id }), locked: undefined }));
        const set = async (frames: Frame[], places: NodeLayout[]) => {
          setState((old) => old && { ...old, frames: put(old.frames, frames), layout: put(old.layout, places.map((node) => withLock(old.layout.find((one) => one.id === node.id), node))) });
          // A new one has to be there before its place.
          for (const frame of frames) if (!(await send(`frame/${frame.id}`, { ...frame, colour: frame.colour ?? null, boxes: frame.boxes ?? null }))) return;
          if (places.length) await send("layout", { by: PAGE, nodes: places });
        };
        void set(frames, places);
        remember({ back: () => void set(before, were), forth: () => void set(frames, places) });
      },
      setRelations: (relations, quiet) => {
        if (!relations.length) return;
        const all = now.current.state?.relations ?? [];
        const before = relations.map((one) => all.find(({ id }) => id === one.id) ?? { ...one, removed: true });
        const set = (relations: Relation[]) => {
          setState((old) => old && { ...old, relations: put(old.relations, relations) });
          void send("relations", { relations });
        };
        set(relations);
        if (!quiet) remember({ back: () => set(before), forth: () => set(relations) });
      },
      showAt,
      unmark: (id) => {
        const was = now.current.state?.badges[id];
        const set = (text: string | null) => void send("badges", { badges: [[id, text]] });
        set(null);
        if (was) remember({ back: () => set(was), forth: () => set(null) });
      },
      setColour: (ids, colour) => {
        const before = (now.current.state?.items ?? []).filter((one) => ids.includes(one.id) && one.colour !== colour).map((one) => [one.id, one.colour] as const);
        if (!before.length) return;
        const set = (all: readonly (readonly [string, Tint | undefined])[]) => { for (const [item, colour] of all) void send(`item/${item}/colour`, { colour: colour ?? null }); };
        const after = before.map(([item]) => [item, colour] as const);
        set(after);
        remember({ back: () => set(before), forth: () => set(after) });
      },
      addItem: async (made, layout, attach, on) => {
        const { id: item } = layout;
        const [file, small] = await Promise.all([made.file && upload(id, made.file), made.small && upload(id, made.small)]);
        // The place comes first, so the box appears where it was dropped.
        setState((old) => old && { ...old, layout: put(old.layout, [layout]) });
        await post(`projects/${id}/item`, { id: item, tab: on, kind: made.kind, text: made.text, name: made.name, file, mime: made.file?.type, small, attach, from: made.from, pin: made.pin });
        void send("layout", { by: PAGE, nodes: [layout] });
        remember({ back: () => void send(`item/${item}/remove`), forth: () => void send(`item/${item}/restore`) });
      },
      editItem: async (item, text, based) => {
        try {
          const sent = post<{ stamp?: string }>(`projects/${id}/item/${item}/text`, { text, stamp: based ?? "" });
          writing = sent.catch(() => {});
          return await sent;
        } catch (error) {
          if (error instanceof Conflict) return { theirs: error.theirs };
          fail(error);
          return undefined;
        }
      },
      saveSketch: async (item, files, based) => {
        try {
          const [file, small] = await Promise.all([upload(id, files.file), upload(id, files.small)]);
          return (await post<{ hash: string }>(`projects/${id}/item/${item}/sketch`, { file, small, stamp: based })).hash;
        } catch (error) {
          // The newer one arrives by itself, and what was drawn here is added to it.
          if (!(error instanceof Conflict)) fail(error);
          return undefined;
        }
      },
      saveData: async (item, text, based, plugin, before) => {
        const isNote = now.current.state?.items.find((one) => one.id === item)?.kind === "note";
        const save = async (text: string, based: string): Promise<{ hash: string }> => {
          if (!isNote) return post(`projects/${id}/item/${item}/data`, { text, stamp: based, plugin });
          return { hash: (await post<{ stamp?: string }>(`projects/${id}/item/${item}/text`, { text, stamp: based, plugin })).stamp ?? "" };
        };
        try {
          const done = await save(text, based);
          // A content has the same name each time, so a step finds out by itself whether somebody else changed it since.
          const go = (text: string, from: string) => void save(text, from).catch((error) => fail(error instanceof Conflict ? new Error("This was changed again since then, so that step was left out.") : error));
          if (before !== undefined && done.hash !== based) remember({ back: () => go(before, done.hash), forth: () => go(text, based) });
          return done;
        } catch (error) {
          if (error instanceof Conflict) return "conflict";
          fail(error);
          return undefined;
        }
      },
      keepCopy: async (item, name, text) => {
        const { state, tab } = now.current;
        const at = state?.layout.find((one) => one.id === item);
        const old = state?.items.find((one) => one.id === item);
        const copy = crypto.randomUUID();
        try {
          await act.addItem(name === undefined ? { kind: "note", text } : { kind: "file", name, file: new File([text], name) }, { ...at, z: undefined, locked: undefined, id: copy, x: (at?.x ?? 0) + (at?.w ?? 360) + 40, y: (at?.y ?? 0) + 40, open: true }, undefined, old?.tab ?? tab);
          if (old?.private) act.setPrivate(copy, true);
          setToast({ text: `This was changed somewhere else at the same time. What you had is in a box beside it${name === undefined ? "" : `, “${name}”`}` });
          return true;
        } catch (error) {
          fail(error);
          return false;
        }
      },
      readItem: (item) => void send(`item/${item}/read`),
      hear: async (item, service, own = false) => {
        try {
          return (await post<{ ask?: string }>(`projects/${id}/item/${item}/sound`, { what: "start", service, own })).ask;
        } catch (error) {
          fail(error);
          return undefined;
        }
      },
      stopHearing: (item, forget) => void send(`item/${item}/sound`, { what: forget ? "drop" : "stop" }),
      recoverItem: (item) => void send(`item/${item}/recover`),
      saveAsNote: async (conversation, layout) => {
        if (!(await to(conversation, "save", { id: layout.id }))) return;
        lay([layout]);
        remember({ back: () => void send(`item/${layout.id}/remove`), forth: () => void send(`item/${layout.id}/restore`) });
        select(layout.id);
      },
      removeAll: async (wantedTalks, wantedItems) => {
        const keeps = kept();
        const [conversations, items] = [wantedTalks.filter((one) => !keeps.has(one)), wantedItems.filter((one) => !isLocked(one))];
        const locked = keeps.get(wantedTalks.find((one) => keeps.has(one)) ?? "");
        if (!conversations.length && !items.length) return void (locked && fail(new Error(lockedSays(nameOf(locked)))));
        setError(undefined);
        const gone: string[] = [];
        try {
          // A conversation takes its branches along, which may be chosen too.
          for (const one of conversations) if (!gone.includes(one)) gone.push(...(await post<{ removed: string[] }>(`projects/${id}/conversation/${one}/remove`)).removed);
          for (const item of items) await post(`projects/${id}/item/${item}/remove`);
        } catch (error) {
          fail(error);
        }
        const step = {
          back: () => { if (gone.length) restore(gone); for (const item of items) void send(`item/${item}/restore`); },
          forth: () => { for (const one of conversations) void to(one, "remove"); for (const item of items) void send(`item/${item}/remove`); },
        };
        remember(step);
        offerBack(`Removed ${gone.length + items.length} boxes`, step);
      },
      removeItem: (item) => {
        if (stays(item)) return;
        const step = { back: () => void send(`item/${item}/restore`), forth: () => void send(`item/${item}/remove`) };
        step.forth();
        remember(step);
        offerBack("Removed from the map", step);
      },
      trashItem: (item) => void (stays(item) ? undefined : send(`item/${item}/trash`).then((done) => done && setToast({ text: "Moved to the Trash" }))),
      addCanvas: async (to, box) => {
        const { tab } = now.current;
        if (!(await send(`tab/${to.id}/add`, { name: to.name })) || !(await boxOf(to.id, box, tab))) return false;
        remember({ back: async () => { if (await unbox(box.id)) await dropCanvas(to.id); }, forth: async () => { if (await send(`tab/${to.id}/restore`)) await send(`item/${box.id}/restore`); } });
        return true;
      },
      moveTo: async (to, items, frames, nodes, box) => {
        const { state, tab } = now.current;
        const ids = new Set([...items, ...frames]);
        const before = [...ids].map((id) => ({ ...(state?.layout.find((one) => one.id === id) ?? { id }), locked: undefined }));
        let cut: [string, string][] = [];
        const go = async (to: string, nodes: NodeLayout[], attach: [string, string][]) => {
          setError(undefined);
          try {
            const done = await post<{ cut: [string, string][]; stayed: string[]; parted: number }>(`projects/${id}/move`, { items, frames, to, nodes, attach, by: PAGE });
            // The server tells everybody else where they are.
            setState((old) => old && { ...old, layout: put(old.layout, nodes.map((node) => withLock(old.layout.find((one) => one.id === node.id), node))) });
            return done;
          } catch (error) {
            fail(error);
            return undefined;
          }
        };
        if (to.fresh && !(await send(`tab/${to.id}/add`, { name: to.name }))) return false;
        const done = await go(to.id, nodes, []);
        if (!done) return false;
        const boxed = !!box && (await boxOf(to.id, box, tab));
        cut = done.cut;
        const step = {
          back: async () => {
            if (boxed && !(await unbox(box.id))) return;
            if ((await go(tab, before, cut)) && boxed) await dropCanvas(to.id, ids);
          },
          forth: async () => {
            if (boxed && !(await send(`tab/${to.id}/restore`))) return;
            const again = await go(to.id, nodes, []);
            if (again) cut = again.cut;
            if (again && boxed) await send(`item/${box.id}/restore`);
          },
        };
        setPast(({ done }) => ({ done: [...done.slice(-99), step], undone: [] }), tab);
        const what = items.length === 1 && !frames.length ? `“${state?.items.find((one) => one.id === items[0])?.title || "Empty note"}”` : items.length ? `${items.length} ${items.length === 1 ? "box" : "boxes"}` : "the frame";
        const lost = cut.length ? `. ${cut.length === 1 ? "A connection to a conversation was" : `${cut.length} connections to conversations were`} cut` : "";
        const parted = done.parted ? `. ${done.parted === 1 ? "A line" : `${done.parted} lines`} to what stayed cannot be seen now` : "";
        const left = done.stayed.length ? `. ${done.stayed.length === 1 ? "A file" : `${done.stayed.length} files`} could not be moved and stayed in the old folder` : "";
        setToast({ text: `${boxed ? "Turned" : "Moved"} ${what} ${boxed ? "into the canvas" : "to"} “${to.name}”${lost}${parted}${left}`, label: "Undo", run: () => { void step.back(); setPast(({ done, undone }) => ({ done: done.filter((one) => one !== step), undone }), tab); } });
        return true;
      },
      duplicate: async (items, frames, nodes) => {
        const { state, tab } = now.current;
        await writing;
        if (!(await send("duplicate", { items, frames, nodes, by: PAGE }))) return false;
        setState((old) => old && { ...old, layout: put(old.layout, nodes) });
        const set = (removed: boolean) => {
          for (const [, item] of items) void send(`item/${item}/${removed ? "remove" : "restore"}`);
          for (const [from, frame] of frames) { const one = state?.frames.find((it) => it.id === from); if (one) void send(`frame/${frame}`, { ...one, id: frame, colour: one.colour ?? null, removed }); }
        };
        setPast(({ done }) => ({ done: [...done.slice(-99), { back: () => set(true), forth: () => set(false) }], undone: [] }), tab);
        return true;
      },
      setPrivate: (item, on) => {
        const set = (on: boolean) => send(`private/${item}`, { on });
        const { state } = now.current;
        const pinned = [...(state?.items ?? []), ...(state?.conversations ?? [])].find((one) => one.id === item)?.pinned;
        void set(on);
        // Hiding takes the pin off, so taking that back puts it on again.
        remember({ back: () => void set(!on).then((done) => done && pinned && send(`pin/${item}`, { on: true })), forth: () => void set(on) });
      },
      setPinned: (item, on) => {
        const set = (on: boolean) => void send(`pin/${item}`, { on });
        const { state } = now.current;
        const before = [...(state?.items ?? []), ...(state?.conversations ?? [])].find((one) => one.id === item)?.pinned;
        set(on);
        // Saying no to a suggestion changes no pin.
        if (before !== on) remember({ back: () => set(!on), forth: () => set(on) });
      },
      attach: (ids, conversation, on, said) => {
        const set = (on: boolean) => ids.forEach((item) => void send(`item/${item}/attach`, { to: conversation, on }));
        const step = { back: () => set(!on), forth: () => set(on) };
        set(on);
        remember(step);
        if (said) offerBack(said, step);
      },
      addFiles: (files, conversation) => document.dispatchEvent(new CustomEvent("wanderful:add", { detail: { pieces: files.map((file) => ({ file })), to: conversation } })),
      copy: (what) => void copy(what).then(() => setToast({ text: what.said }), fail),
      saveFile: (item) => void bytesOf(item.file!.hash).then((bytes) => download(item.title, bytes), fail),
      exportTo: ({ plugin, format, print, png }, ids, hidden) => void postFor(`projects/${id}/export`, { plugin, format, tab: now.current.tab, ids, hidden }).then(async (answer) => {
        // An archive comes as it is.
        const zip = answer.headers.get("x-name");
        if (zip) return download(decodeURIComponent(zip), await answer.blob());
        const { files } = (await answer.json()) as { files: { name: string; text: string }[] };
        if (print) return printPage(files[0]!.text);
        if (png) return download(files[0]!.name.replace(/\.svg$/i, ".png"), await pngOf(files[0]!.text));
        for (const { name, text } of files) download(name, text);
      }).catch(fail),
      branch: async (branch, at, stay) => {
        const node: NodeLayout = { id: branch.id, ...at, open: true };
        // The place comes first, so the branch appears where its draft was.
        if (at) setState((old) => old && { ...old, layout: put(old.layout, [node]) });
        if (!(await send("branch", { ...branch, tab: now.current.tab }))) return false;
        if (at) void send("layout", { by: PAGE, nodes: [node] });
        if (stay) setToast({ text: "Asked in a new conversation", label: "Open", run: () => select(branch.id) });
        else select(branch.id);
        return true;
      },
      rewind: async (exchange, question, questionId, items, named) => {
        setError(undefined);
        try {
          const { earlier, removed } = await post<{ earlier?: string; removed?: boolean }>(`projects/${id}/rewind/${exchange}`, { question, questionId, items, named });
          if (earlier) setToast(removed ? { text: "Went back to this question. The earlier answers are in the bin in the project menu", label: "Bring back as a branch", run: () => restore([earlier]) } : { text: "Went back to this question. The earlier answers are still used, so they stay as a branch", label: "Show", run: () => select(earlier) });
          return true;
        } catch (error) {
          fail(error);
          return false;
        }
      },
      again: (conversation) => void to(conversation, "again"),
      decide: (conversation, action, key, allow, forConversation, always) => void to(conversation, "decide", { action, key, allow, forConversation, always }),
      answer: (conversation, action, key, answer) => to(conversation, "answer", { action, key, ...answer }),
      goOn: (conversation, go) => void to(conversation, "go-on", { go }),
      stop: (conversation) => void to(conversation, "stop"),
      setMode: (conversation, mode) => void to(conversation, "mode", { mode }),
      useNewInstructions: (conversation) => void to(conversation, "instructions"),
      setModel: (conversation, model) => void to(conversation, "model", model),
      rename,
      remove: (conversation) => void remove(conversation),
      restore,
      arrange,
      select: (box) => select(box),
      goTo,
      followLink,
      openReader: (conversation, exchange) => {
        setChosen(conversation);
        if (!now.current.reader) cameFrom.current = document.activeElement?.closest<HTMLElement>("[data-node] *") ?? undefined;
        setReader({ id: conversation, exchange });
      },
    };
  }, [id, fail, goTab]);

  const loaded = !!whole;
  useEffect(() => { if (to && loaded) act.goTo(to); }, [to, loaded, act]);

  const allowed = useMemo(() => (viewing ? onlyViewing(act) : act), [act, viewing]);

  const step = useCallback((from: "done" | "undone") => {
    if (viewing) return;
    const { past } = now.current;
    const last = past[from].at(-1);
    if (!last) return;
    const other = from === "done" ? "undone" : "done";
    setPast({ ...past, [from]: past[from].slice(0, -1), [other]: [...past[other], last] });
    if (from === "done") last.back();
    else last.forth();
  }, [viewing]);
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest?.("input, textarea:not([data-fresh]), select")) return;
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z" || document.querySelector(".reader .pic")) return;
      event.preventDefault();
      step(event.shiftKey ? "undone" : "done");
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [step]);

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setMenu(false);
      setJump((on) => !on);
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);
  // Escape leaves the full screen, and on the map the chosen box. What is open above them takes it first.
  const closeReader = () => {
    const { id } = reader!;
    setGoal({ id, calm: true });
    setReader(undefined);
    // The keys go back to where they were, or to the box when that place is gone.
    setTimeout(() => (cameFrom.current?.isConnected ? cameFrom.current : document.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`))?.focus({ preventScroll: true }));
  };
  const leave = useRef(() => {});
  leave.current = () => {
    if (shownReader || shownNote) return closeReader();
    // A first question over the whole page closes itself.
    if (document.querySelector(".reader")) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    setChosen(NOTHING);
  };
  useEffect(() => {
    let above = false;
    const before = (event: KeyboardEvent) => { if (event.key === "Escape") above = !!document.querySelector("dialog[open], [role=dialog], [role=menu], .cm"); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !above && !event.defaultPrevented && !event.isComposing) leave.current(); };
    // Pages and plugins in frames pass theirs on.
    const framed = (event: MessageEvent) => { if (event.data === "escape" && [...document.querySelectorAll("iframe")].some((one) => one.contentWindow === event.source)) leave.current(); };
    document.addEventListener("keydown", before, true);
    document.addEventListener("keydown", key);
    addEventListener("message", framed);
    return () => {
      document.removeEventListener("keydown", before, true);
      document.removeEventListener("keydown", key);
      removeEventListener("message", framed);
    };
  }, []);
  // The menu closes with Escape or a press anywhere else.
  useEffect(() => {
    if (!menu) return;
    const leave = (event: Event) => { if (!menuBox.current?.contains(event.target as Node) && !cog.current?.contains(event.target as Node)) setMenu(false); };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setMenu(false);
      cog.current?.focus();
    };
    document.addEventListener("pointerdown", leave, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", leave, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [menu]);

  // What the user is looking at counts as seen.
  const unseen = current?.unread;
  useEffect(() => {
    const look = () => void (unseen && !document.hidden && post(`projects/${id}/conversation/${active}/seen`).catch(() => {}));
    if (unseen) look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [unseen, active, id]);

  // Say when another conversation has something new.
  const kinds = useRef<Map<string, string>>(undefined);
  useEffect(() => {
    if (!whole) return;
    const before = kinds.current;
    kinds.current = new Map(whole.conversations.map((item) => [item.id, statusOf(item, whole.exchanges.filter((one) => one.conversationId === item.id)).kind]));
    if (!before) return;
    for (const item of whole.conversations) {
      const kind = kinds.current.get(item.id);
      if (item.id === active || item.removed || kind === before.get(item.id) || (kind !== "asking" && kind !== "new" && kind !== "failed")) continue;
      const what = { asking: "needs your answer", new: "has answered", failed: "has failed" }[kind];
      setToast({ text: `“${nameOf(item)}” ${what}${item.tab === now.current.tab ? "" : `, in ${whole.tabs.find((one) => one.id === item.tab)?.name}`}`, label: "Show", run: () => act.select(item.id) });
    }
  }, [whole, active, act]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 8000);
    return () => clearTimeout(timer);
  }, [toast]);

  if (link === "signed-out") return <Gone />;
  if (!whole || !state) return <main className="hin">{error ? <><p className="err" role="alert">{error}</p><a href="#">Projects</a></> : <p>Opening…</p>}</main>;

  const tabCall = (one: string, what: string, body?: unknown) => post(`projects/${id}/tab/${one}/${what}`, body).then(() => true, (error) => (fail(error), false));
  const addTab = async () => {
    const made = crypto.randomUUID();
    if (await tabCall(made, "add", { name: newName(whole.tabs) })) goTab(made);
  };
  const removeTab = async (gone: string) => {
    const at = tabs.findIndex((one) => one.id === gone);
    if (!(await tabCall(gone, "remove"))) return;
    goTab((tabs[at + 1] ?? tabs[at - 1])!.id);
    setToast({ text: `Removed “${tabs[at]!.name}”. Its files stay in the folder`, label: "Undo", run: () => void tabCall(gone, "restore").then((done) => done && goTab(gone)) });
  };
  const removedTabs = whole.tabs.filter((one) => one.removed);
  const removed = state.conversations.filter((item) => item.removed && !item.trashed);
  const removedItems = state.items.filter((item) => item.removed && !item.trashed);
  const empty = async (boxes: string[], talks: string[]) => {
    for (const one of boxes) await post(`projects/${id}/item/${one}/trash`);
    if (talks.length) await post(`projects/${id}/trash`, { ids: talks });
  };
  const binned = removedTabs.length + removed.length + removedItems.length;
  /** For the search field, asked when it opens: what the menus offer, also from plugins, and every page of Settings. */
  const commands = (): Command[] => [
    ...offers.current(),
    ...(viewing ? [] : [{ label: "New canvas", icon: "plus" as const, run: () => void addTab() }]),
    { label: viewing ? "Leave view mode" : "View mode", icon: "view", run: switchMode },
    ...(viewing ? [] : [{ label: "Bin", icon: "trash" as const, run: () => setBin(true) }]),
    ...SECTIONS.filter((section) => section !== "This project" || !viewing).map((section): Command => ({ label: `Settings: ${section}`, icon: "cog", run: () => setSettings({ section }) })),
    ...(plugins ?? []).filter((one) => one.enabled).map((one): Command => ({ label: `Settings: ${one.name}`, about: "Plugin", icon: "cog", run: () => setSettings({ section: "Plugins", plugin: one.id }) })),
  ];
  const setPlace = (place: Place) => post(`projects/${id}/place`, { place }).catch(fail);
  const asking = whole.conversations.filter((item) => !item.removed && item.id !== active && tabs.some((one) => one.id === item.tab) && statusOf(item, whole.exchanges.filter((one) => one.conversationId === item.id)).kind === "asking");
  return (
    <CommandsContext value={allowed}><ViewingContext value={viewing}><ModelsContext value={firstModels}>
      <ItemsContext value={items}><RefsContext value={refs}><UsesContext value={uses}><LinkedContext value={linked}>
      <HelpContext value={help}><PluginsContext value={plugins ?? []}><ServicesContext value={sound}><DueContext value={due}><ReaderContext value={shownNote?.id}>
      <div className={`page ${viewing ? "viewing" : ""}`}>
        <header id="bar">
          <a href="#">Projects</a><Icon name="chev" /><ProjectName name={state.project.name} path={state.project.path} rename={viewing ? undefined : (name) => void post(`projects/${id}/name`, { name }).catch(fail)} />
          {tabs.length < 2 && <button className="nwt" onClick={() => void addTab()} title="New canvas in this project"><Icon name="plus" /><span className="wide">New canvas</span></button>}
          {asking.length > 0 && <button className="asks" onClick={() => act.select(asking[0]!.id)}>{asking.length === 1 ? "1 needs your answer" : `${asking.length} need your answer`}</button>}
          <button className={`cog mode ${viewing ? "act" : ""}`} onClick={switchMode} aria-pressed={viewing} aria-label="View mode" title={viewing ? "The canvas is locked. Click for edit mode" : "Switch to view mode to lock the canvas"}><Icon name="view" /></button>
          <button className={`cog mode ${isBare ? "act" : ""}`} onClick={switchBare} aria-pressed={isBare} aria-label="Whiteboard" title={isBare ? `Whiteboard is on. Hold ${PEEK_KEY} to see frames and lines. Click to leave` : "Whiteboard: only what is in the boxes, placed freely"}><Icon name="bare" /></button>
          <button className="cog" onClick={() => { setMenu(false); setJump(true); }} aria-label="Find a box or command" title={`Find a box or command (${/Mac/.test(navigator.platform) ? "⌘" : "Ctrl+"}K)`}><Icon name="search" /></button>
          <button className="cog" ref={cog} onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label="Project menu" title="Project menu"><Icon name="cog" /></button>
        </header>
        {tabs.length > 1 && <Tabs state={whole} tabs={tabs} open={tab} fixed={viewing} go={goTab} add={() => void addTab()} rename={(one, name) => void tabCall(one, "name", { name })} remove={(one) => void removeTab(one)} order={(ids) => void post(`projects/${id}/tabs`, { ids }).catch(fail)} />}
        {menu && (
          <div className="menu" ref={menuBox} role="dialog" aria-label="Project menu">
            {!viewing && current && models && models.models.length > 0 && <div className="llm" role="group" aria-label={`Model for “${nameOf(current)}”`}>This chat <ModelPicker name={nameOf(current)} model={current.model} models={models.models} pick={(model) => act.setModel(current.id, model)} /></div>}
            {!viewing && current && <label>Permissions <ModePicker name={nameOf(current)} mode={current.mode} pick={(mode) => act.setMode(current.id, mode)} /></label>}
            <QuickSettings preferences={preferences} viewing={viewing} />
            <div className="rows">
              {ON_THIS_MAC && <button title={state.project.path} onClick={() => { setMenu(false); post(`projects/${id}/show-folder`).catch(fail); }}><Icon name="folder" />Open project in Finder</button>}
              <button onClick={() => { setMenu(false); act.copy(referenceTo(id, { canvas: tab }, tabs.find((one) => one.id === tab)!.name)); }}><Icon name="copy" />Copy canvas as reference</button>
              {binned > 0 && !viewing && <div className="pair">
                <button onClick={() => { setMenu(false); setBin(true); }}><Icon name="trash" />Bin ({binned})…</button>
                {removed.length + removedItems.length > 0 && <EmptyBin trash={state.folder.trash} files={removedItems.some((item) => item.own && item.path)} empty={() => empty(removedItems.map((item) => item.id), removed.map((one) => one.id)).catch(fail)} />}
              </div>}
              <button autoFocus onClick={openSettings} aria-haspopup="dialog" aria-keyshortcuts="Meta+, Control+,"><Icon name="cog" />Settings…<kbd aria-hidden="true">{/Mac/.test(navigator.platform) ? "⌘," : "Ctrl+,"}</kbd></button>
            </div>
          </div>
        )}
        {state.folder.became && !toldGit && !viewing && (
          <div className="note" role="status">
            <span>This folder is now in a git repository, so notes and dropped files can end up in git.</span>
            <button className="chip" onClick={() => setPlace("contained")}>Keep apart</button>
            <button className="chip" onClick={() => { setToldGit(true); post(`projects/${id}/git-known`).catch(fail); }}>Leave it</button>
          </div>
        )}
        {!!state.folder.arrivals?.left && !viewing && (
          <div className="note" role="status">
            <span>{state.folder.arrivals.left} new files are in the folder. They were too many to put them all on the canvas.</span>
            <button className="chip" onClick={() => { document.dispatchEvent(new CustomEvent("wanderful:from-folder")); post(`projects/${id}/arrivals`, { seen: true }).catch(fail); }}>Choose…</button>
            <button className="chip" onClick={() => { post(`projects/${id}/arrivals`, { seen: true }).catch(fail); }}>Leave them</button>
          </div>
        )}
        {state.folder.problem && <p className="note" role="status">Some boxes have no file yet. {state.folder.problem}</p>}
        {link === "lost" && <p className="note" role="status">Not connected. Trying again…</p>}
        {models?.models.length === 0 && <section className="signs plugins" aria-label="Connect a provider"><Connect state={models} setState={setModels} /></section>}
        {state.commands.map((item) => (
          <div className="note" key={item.id}>
            <span>{item.locks ? "Still running, so other file changes wait for it: " : "Still running: "}<code>{item.command}</code></span>
            <button className="chip" onClick={() => post(`projects/${id}/command/${item.id}`, { what: "end" }).catch(fail)}>End it</button>
            <button className="chip" onClick={() => post(`projects/${id}/command/${item.id}`, { what: "release" }).catch(fail)}>Leave it running</button>
          </div>
        ))}
        {error && <div className="note" role="alert"><span className="err">{error}</span><button className="ib" onClick={() => setError(undefined)} aria-label="Dismiss"><Icon name="close" /></button></div>}
        <main className="body">
          <MapView key={tab} tab={tab} first={tab === whole.tabs[0]?.id} state={state} whole={whole} active={active} setActive={(id) => setChosen(id ?? NOTHING)} fail={fail} goal={goal} covered={!!shownReader || !!shownNote} showContext={look.context} colours={look.colours} snap={look.snap} grid={GRIDS[look.grid]} theme={look.theme} plain={look.boxes !== "header"} bare={isBare}
            offers={offers} history={{ undo: past.done.length ? () => step("done") : undefined, redo: past.undone.length ? () => step("undone") : undefined }} />
          {shownReader && <Reader key={shownReader.id} state={whole} id={shownReader.id} exchange={shownReader.exchange} close={closeReader} />}
          {shownNote && <NoteReader key={shownNote.id} item={shownNote} exchanges={state.exchanges} conversations={visible} close={closeReader} />}
          <div className="toasts" role="status">
            {pointed && <div className="toast point"><span>{pointed.text || pointed.name}</span><button onClick={() => { setPointed(undefined); act.showAt(pointed.id); }} title={`Go to “${pointed.name}”`}>Go there</button><button className="shut" onClick={() => setPointed(undefined)} aria-label="Close" title="Close"><Icon name="close" /></button></div>}
            {toast && <div className="toast"><span>{toast.text}</span>{toast.run && !(viewing && toast.label === "Undo") && <button onClick={() => { toast.run!(); setToast(undefined); }}>{toast.label}</button>}</div>}
          </div>
        </main>
        {settings && <Settings preferences={preferences} sound={settings === "sound"} {...(typeof settings === "object" && settings)} close={() => setSettings(false)} project={!viewing && <ProjectSettings id={id} place={state.project.place} folder={state.folder} />} />}
        {bin && <Bin trash={state.folder.trash} tabs={removedTabs} conversations={removed} items={removedItems} close={() => setBin(false)}
          restoreTab={(one) => void tabCall(one, "restore").then((done) => done && goTab(one))} restoreItem={(one) => void post(`projects/${id}/item/${one}/restore`).catch(fail)}
          empty={empty} />}
        {jump && <Jump state={whole} tab={tab} commands={commands} close={() => setJump(false)} go={(box, answer) => { setJump(false); act.goTo({ box, answer }); }} />}
        {!viewing && <PassageAsk conversations={visible} current={current?.id} conversationOf={(exchange) => state.exchanges.find((one) => one.id === exchange)?.conversationId} />}
        <GoTo select={act.select} />
      </div>
      </ReaderContext></DueContext></ServicesContext></PluginsContext></HelpContext>
      </LinkedContext></UsesContext></RefsContext></ItemsContext>
    </ModelsContext></ViewingContext></CommandsContext>
  );
}

/** Marked passages are part of an answer's text, so their clicks are caught here. */
function GoTo({ select }: { select: (id: string) => void }) {
  useEffect(() => {
    const go = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== "Enter") return;
      const id = (event.target as Element).closest?.<HTMLElement>("mark[data-goto][role=link]")?.dataset.goto;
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

/** The name of the project, and a click to change it. Only the name here: the folder keeps its own. */
function ProjectName({ name, path, rename }: { name: string; path: string; /** Not there when it cannot be changed. */ rename?(name: string): void }) {
  const [naming, setNaming] = useState(false);
  const done = (wanted: string) => {
    setNaming(false);
    if (wanted.trim() && wanted.trim() !== name) rename?.(wanted);
  };
  if (!rename) return <b title={path}>{name}</b>;
  if (!naming) return <b><button className="pname" title={`${path}\nClick to rename`} aria-label={`Rename ${name}`} onClick={() => setNaming(true)}>{name}</button></b>;
  return (
    <b><input className="ren" name="project" aria-label="Name of the project" defaultValue={name} autoFocus onFocus={(event) => event.target.select()} onBlur={(event) => done(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setNaming(false);
      }} /></b>
  );
}
