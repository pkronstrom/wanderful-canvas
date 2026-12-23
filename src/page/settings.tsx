import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Helpers, ModelsState, PluginInfo, ServicesState } from "../shared.ts";
import { AllowedList } from "./allowed.tsx";
import { get, messageOf, post } from "./api.ts";
import { keepLook, type Look, nextSize, readLook } from "./look.ts";
import { Icon } from "./parts.tsx";
import { HelperModels, StartModel } from "./picker.tsx";
import { SkillSettings } from "./skills.tsx";
import { PluginSettings } from "./plugin-settings.tsx";
import { SoundServices } from "./services.tsx";
import { SignIns } from "./sign-ins.tsx";

/** The canvas uses these too. On the projects page they are only needed when Settings opens. */
export function useSettings(fail: (error: unknown) => void, needed = true) {
  const [look, setLook] = useState(readLook);
  const [models, setModels] = useState<ModelsState>();
  const [plugins, setPlugins] = useState<PluginInfo[]>();
  const [services, setServices] = useState<ServicesState>();
  const [modelError, setModelError] = useState<string>();
  const [pluginError, setPluginError] = useState<string>();
  useEffect(() => keepLook(look), [look]);
  const reload = useCallback(() => {
    get<ModelsState>("models").then((state) => { setModels(state); setModelError(undefined); }, (error) => { setModelError(messageOf(error)); fail(error); });
  }, [fail]);
  useEffect(() => {
    if (!needed) return;
    reload();
    get<PluginInfo[]>("plugins").then((all) => { setPlugins(all); setPluginError(undefined); }, (error) => { setPluginError(messageOf(error)); fail(error); });
    get<ServicesState>("services").then(setServices, fail);
  }, [needed, reload, fail]);
  // A sign-in can finish after the user switches sections or closes Settings.
  const pending = models?.signIn.pending?.url;
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(reload, 1500);
    return () => clearInterval(timer);
  }, [pending, reload]);
  // A plugin can give models, which come and go with it.
  const changePlugins = useCallback((all: PluginInfo[]) => { setPlugins(all); reload(); }, [reload]);
  return { look, setLook, models, setModels, plugins, setPlugins: changePlugins, services, setServices, modelError, pluginError };
}

export function useSettingsShortcut(open: () => void) {
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key !== "," || event.shiftKey || event.altKey || event.isComposing) return;
      event.preventDefault();
      if (!event.repeat) open();
    };
    document.addEventListener("keydown", keys, true);
    return () => document.removeEventListener("keydown", keys, true);
  }, [open]);
}

type Preferences = ReturnType<typeof useSettings>;
type Appearance = Pick<Preferences, "look" | "setLook">;

function TextSize({ look, setLook }: Appearance) {
  const step = (up: boolean, label: string, sign: string) => {
    const text = nextSize(look.text, up);
    return <button className="chip" disabled={text === undefined} onClick={() => text !== undefined && setLook({ ...look, text })} aria-label={label} title={label}>{sign}</button>;
  };
  return <span className="size">{step(false, "Smaller text", "A−")}<output aria-label="Text size">{Math.round(look.text * 100)}%</output>{step(true, "Larger text", "A+")}</span>;
}

function Ticks({ look, setLook }: Appearance) {
  const all = [["context", "Highlight what this chat can see", "The earlier questions, files and boxes that the selected chat takes into account"], ["colours", "Colour branches"], ["snap", "Snap to grid", "Hold Option or Alt to place a box freely"]] as const;
  return all.map(([key, label, title]) => <label key={key} title={title}><input type="checkbox" name={key} checked={look[key]} onChange={() => setLook({ ...look, [key]: !look[key] })} />{label}</label>);
}

/** What is changed most often, for the menu on a canvas. All of it is in Settings too. */
export const QuickSettings = ({ preferences: { look, setLook, models, setModels }, viewing }: { preferences: Preferences; viewing: boolean }) => (
  <div className="quick">
    {!viewing && !!models?.models.length && <div className="llm">New chats <StartModel state={models} set={setModels} /></div>}
    <div>Text size <TextSize look={look} setLook={setLook} /></div>
    <Ticks look={look} setLook={setLook} />
  </div>
);

function LookSettings({ look, setLook }: Appearance) {
  return (
    <div className="appearance">
      <h2>Look</h2>
      <label>Theme <select name="theme" value={look.theme} onChange={(event) => setLook({ ...look, theme: event.target.value as Look["theme"] })}><option value="minimal">Minimal</option><option value="hidden">Hidden</option><option value="technical">Technical</option><option value="technical-dark">Technical dark</option><option value="transit">Transit (trial)</option></select></label>
      <div>Text size<TextSize look={look} setLook={setLook} /></div>
      <Ticks look={look} setLook={setLook} />
      <label><input type="checkbox" name="debug" checked={look.debug} onChange={() => setLook({ ...look, debug: !look.debug })} />Debug info, such as tokens</label>
    </div>
  );
}

function ModelSettings({ models, setModels, modelError }: Pick<Preferences, "models" | "setModels" | "modelError">) {
  const [error, setError] = useState<string>();
  const pick = (helpers: Helpers) => {
    setError(undefined);
    post<ModelsState>("helpers", helpers).then(setModels, (error) => setError(messageOf(error)));
  };
  return (
    <>
      {modelError && <p className="err" role="alert">{modelError}</p>}
      {models ? <SignIns state={models} setState={setModels} /> : !modelError && <p>Loading…</p>}
      {!!models?.models.length && <section className="helpers"><h2>New conversations</h2><section><small>The model a new conversation starts with. A branch keeps the model it comes from, and you can change any of them later.</small><div className="llm"><StartModel state={models} set={setModels} /></div></section></section>}
      {!!models?.models.length && <HelperModels state={models} pick={pick} />}
      {error && <p className="err" role="alert">{error}</p>}
    </>
  );
}

// A modal dialog keeps the page out of reach, but Tab can still go to the browser's address bar.
function keys(event: React.KeyboardEvent<HTMLDialogElement>) {
  event.stopPropagation();
  if (event.key !== "Tab") return;
  const fields = [...event.currentTarget.querySelectorAll<HTMLElement>("button, input, select, textarea, summary, a[href], [tabindex]")]
    .filter((field) => field.tabIndex >= 0 && !field.matches(":disabled") && field.getClientRects().length);
  if (event.target !== event.currentTarget && event.target !== (event.shiftKey ? fields[0] : fields.at(-1))) return;
  event.preventDefault();
  (event.shiftKey ? fields.at(-1) : fields[0])?.focus();
}

/** `project`: what is only about the open project. `sound`: opened to choose what turns sound into text. */
export function Settings({ preferences, close, project, sound = false }: { preferences: Preferences; close(): void; project?: React.ReactNode; sound?: boolean }) {
  const box = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = box.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const { look, setLook, plugins, setPlugins, services, setServices, pluginError } = preferences;
  const sections = [
    { name: "Look", content: <LookSettings look={look} setLook={setLook} /> },
    { name: "Models", content: <ModelSettings {...preferences} /> },
    { name: "Commands", content: <AllowedList /> },
    { name: "Plugins", content: <PluginSettings plugins={plugins} set={setPlugins} loadError={pluginError}><SoundServices state={services} set={setServices} first={sound} /></PluginSettings> },
    { name: "Skills", content: <SkillSettings /> },
    ...(project ? [{ name: "This project", content: project }] : []),
  ];
  const [current, setCurrent] = useState(sound ? "Plugins" : "Look");
  return (
    <dialog ref={box} className="settings" aria-labelledby="settings-title" onKeyDown={keys} onPaste={(event) => event.stopPropagation()}
      onCancel={close} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="preferences">
        <header><h1 id="settings-title">Settings</h1><button className="ib" onClick={close} aria-label="Close" title="Close"><Icon name="close" /></button></header>
        <nav aria-label="Settings sections">
          {sections.map(({ name }) => <button key={name} aria-current={name === current ? "page" : undefined} onClick={() => setCurrent(name)}>{name}</button>)}
        </nav>
        {/* Keep partly filled forms and their scroll positions when looking at another section. */}
        {sections.map(({ name, content }) => <section className="preferences-body" key={name} aria-label={name} hidden={name !== current}>{content}</section>)}
      </div>
    </dialog>
  );
}
