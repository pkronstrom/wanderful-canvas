import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ModelsState, PluginInfo, ServicesState } from "../shared.ts";
import { AllowedList } from "./allowed.tsx";
import { get, messageOf } from "./api.ts";
import { ConnectionSettings } from "./connections.tsx";
import { Jobs } from "./jobs.tsx";
import { BOXES, GRIDS, THEMES, keepLook, type Look, nextSize, readLook } from "./look.ts";
import { Icon } from "./parts.tsx";
import { StartModel } from "./picker.tsx";
import { SkillSettings } from "./skills.tsx";
import { NewCanvases } from "./place.tsx";
import { PluginPage, PluginPages, PluginSettings, usePlugins } from "./plugin-settings.tsx";
import { Providers } from "./providers.tsx";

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
  // A plugin can give models, also for sound, which come and go with it.
  const changePlugins = useCallback((all: PluginInfo[]) => { setPlugins(all); reload(); get<ServicesState>("services").then(setServices, fail); }, [reload, fail]);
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
  const all = [["context", "Show what this chat knows", "Highlights the earlier questions, files and boxes that the selected chat takes into account"], ["colours", "Colour branches"], ["snap", "Snap to grid", "Hold Option or Alt to place a box freely"]] as const;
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

/** A piece of a canvas, made of the same parts and styles as a real one, so it cannot look different. Nothing in it can be used. */
const CanvasSample = ({ theme, boxes }: Pick<Look, "theme" | "boxes">) => (
  <div className="sample" inert aria-hidden="true">
    <div className={`stage ${theme === "hidden" || boxes !== "header" ? "calm" : ""} ${boxes === "header" ? "" : "plain"}`}>
      <div className="world">
        <svg className="edges">
          {["M246 58H259Q272 58 272 51T285 44H296", "M246 74H258Q270 74 270 86V120Q270 132 282 132H296"].map((path, i) => <g key={path} style={{ ["--bc" as string]: `var(--h${i + 1})` }}><path d={path} /></g>)}
        </svg>
        <section className="node on" style={{ left: 16, top: 18, width: 230 }}>
          <header className="hd"><Icon name="agent" /><span className="nt">Garden pond</span></header>
          <div className="bd"><div className="ans"><p>Dig it where it gets <strong>six hours of sun</strong>, away from trees.</p><p>Which plants do you want?</p></div></div>
        </section>
        <section className="node low" data-branch="" style={{ left: 296, top: 18, width: 200, ["--bc" as string]: "var(--h1)" }}>
          <header className="hd"><Icon name="branch" /><span className="nt">Water plants</span></header>
          <div className="med">Lilies and irises</div>
        </section>
        <section className="node item is-note low" data-tint="yellow" style={{ left: 296, top: 112, width: 200 }}>
          <header className="hd"><Icon name="note" /><span className="nt">Shopping list</span></header>
          <div className="med">Liner, stones, a pump</div>
        </section>
      </div>
    </div>
  </div>
);

function LookSettings({ look, setLook }: Appearance) {
  return (
    <div className="appearance">
      <h2>Look</h2>
      <fieldset className="themes">
        <legend>Theme</legend>
        {(Object.keys(THEMES) as Look["theme"][]).map((theme) => (
          <label key={theme}>
            <svg aria-hidden="true" viewBox="0 0 124 76" data-preview={theme}>
              <path d="M43 37H55L65 20H80" fill="none" stroke="var(--h1)" strokeWidth="2" />
              <path d="M43 37H55L65 55H80" fill="none" stroke="var(--h2)" strokeWidth="2" />
              {theme === "transit" && <circle cx="55" cy="37" r="3" fill="var(--paper)" stroke="var(--deep)" strokeWidth="2" />}
              {[[8, 24], [76, 7], [76, 42]].map(([x, y], i) => (
                <g key={i} transform={`translate(${x} ${y})`}>
                  <rect width="40" height="26" rx={theme === "sprout" ? 6 : theme === "minimal" ? 4 : 1} fill={theme === "hidden" ? "var(--sea)" : "var(--paper)"}
                    stroke={i === 0 ? "var(--deep)" : theme === "hidden" ? "none" : "var(--line)"} strokeWidth={i === 0 ? 2 : 1} />
                  <text x="5" y="12" fill="var(--ink)">Aa</text>
                  <path d="M5 17H34M5 21H25" stroke="var(--mut)" />
                </g>
              ))}
            </svg>
            <input type="radio" name="theme" value={theme} checked={look.theme === theme} onChange={() => setLook({ ...look, theme })} />
            {THEMES[theme]}
          </label>
        ))}
      </fieldset>
      <CanvasSample theme={look.theme} boxes={look.boxes} />
      <label>Boxes <select name="boxes" value={look.boxes} onChange={(event) => setLook({ ...look, boxes: event.target.value as Look["boxes"] })}>{Object.entries(BOXES).map(([boxes, name]) => <option key={boxes} value={boxes}>{name}</option>)}</select></label>
      <label>Light or dark <select name="shade" value={look.shade ?? ""} onChange={(event) => setLook({ ...look, shade: (event.target.value || undefined) as Look["shade"] })}><option value="">Same as the device</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
      <label title="Boxes line up with it when you move or resize them">Grid <select name="grid" value={look.grid} onChange={(event) => setLook({ ...look, grid: event.target.value as Look["grid"] })}>{(Object.keys(GRIDS) as Look["grid"][]).map((grid) => <option key={grid} value={grid}>{grid === "fine" ? "Fine" : "Normal"}</option>)}</select></label>
      <div>Text size<TextSize look={look} setLook={setLook} /></div>
      <Ticks look={look} setLook={setLook} />
      <label><input type="checkbox" name="debug" checked={look.debug} onChange={() => setLook({ ...look, debug: !look.debug })} />Debug info, such as tokens</label>
    </div>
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

/** `This project` is only there on a canvas. */
export const SECTIONS = ["Look", "New canvases", "Providers", "Jobs", "Commands", "Skills", "Connections", "Plugins", "This project"] as const;
/** `project`: what is only about the open project. `sound`: opened to choose what turns sound into text. `section`: the one to begin with. `plugin`: the page of one, in the section of plugins. */
export function Settings({ preferences, close, project, sound = false, section = sound ? "Jobs" : "Look", plugin }: { preferences: Preferences; close(): void; project?: React.ReactNode; sound?: boolean; section?: string; plugin?: string }) {
  const box = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = box.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const { look, setLook, plugins, setPlugins, pluginError } = preferences;
  const [current, setCurrent] = useState(section);
  const manager = usePlugins(plugins, setPlugins, pluginError);
  const sections = [
    { name: "Look", content: <LookSettings look={look} setLook={setLook} /> },
    { name: "New canvases", content: <NewCanvases /> },
    { name: "Providers", content: <Providers {...preferences} manager={manager} /> },
    { name: "Jobs", content: <Jobs plugins={plugins} state={preferences.models} set={preferences.setModels} services={preferences.services} setServices={preferences.setServices} sound={sound} /> },
    { name: "Commands", content: <AllowedList /> },
    { name: "Skills", content: <SkillSettings /> },
    { name: "Connections", content: <ConnectionSettings shown={current === "Connections"} /> },
    { name: "Plugins", content: <PluginSettings manager={manager} /> },
    ...(project ? [{ name: "This project", content: project }] : []),
  ];
  /** The plugin whose page is open, in the section of plugins. */
  const [page, setPage] = useState(plugin);
  const shown = current === "Plugins" ? plugins?.find(({ id }) => id === page) : undefined;
  const go = (section: string, plugin?: string) => { setCurrent(section); setPage(plugin); };
  const pages = useMemo(() => ({ names: Object.fromEntries((plugins ?? []).map(({ id, name }) => [id, name])), open: (id: string) => { setCurrent("Plugins"); setPage(id); } }), [plugins]);
  const mine = plugins?.filter(({ enabled }) => enabled) ?? [];
  return (
    <PluginPages value={pages}><dialog ref={box} className="settings" aria-labelledby="settings-title" onKeyDown={keys} onPaste={(event) => event.stopPropagation()}
      onCancel={close} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="preferences">
        <header><h1 id="settings-title">Settings</h1><button className="ib" onClick={close} aria-label="Close" title="Close"><Icon name="close" /></button></header>
        <nav aria-label="Settings sections">
          {sections.map(({ name }) => <button key={name} aria-current={name === current && !mine.some((one) => one === shown) ? "page" : undefined} onClick={() => go(name)}>{name}</button>)}
          {mine.length > 0 && <div role="group" aria-label="Plugins that are on">{mine.map((one) => <button key={one.id} aria-current={one === shown ? "page" : undefined} onClick={() => go("Plugins", one.id)}>{one.name}</button>)}</div>}
        </nav>
        {/* Keep partly filled forms and their scroll positions when looking at another section. */}
        {sections.map(({ name, content }) => <section className="preferences-body" key={name} aria-label={name} hidden={name !== current || !!shown}>{content}</section>)}
        {shown && <section className="preferences-body" key={`plugin ${shown.id}`} aria-label={shown.name}><PluginPage plugin={shown} manager={manager} back={() => setPage(undefined)} /></section>}
      </div>
    </dialog></PluginPages>
  );
}
