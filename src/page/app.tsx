import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { targetInHash } from "../ref-link.ts";
import type { Choice, Place, ProjectInfo, ProjectListItem } from "../shared.ts";
import { get, messageOf, post, postAgain, SignedOut } from "./api.ts";
import { followKeyboard, HERE, readLook, showLook } from "./look.ts";
import { Icon } from "./parts.tsx";
import { PlaceChoice } from "./place.tsx";
import { ProjectView } from "./project.tsx";
import { Settings, useSettings, useSettingsShortcut } from "./settings.tsx";
import { Gone } from "./sign-ins.tsx";

/** The project in the address, and what a link points to in it. That part is taken out, so loading the page again does not go there again. */
const readAddress = () => {
  const project = new URLSearchParams(location.hash.slice(1)).get("project");
  const to = targetInHash(location.hash)?.to;
  if (to) history.replaceState(null, "", `/#${new URLSearchParams({ project: project! })}`);
  return { project, to };
};

function App() {
  const [{ project, to }, setAddress] = useState(readAddress);
  useEffect(() => {
    // A link to one canvas is read when the page starts.
    const changed = () => (new URLSearchParams(location.hash.slice(1)).has("tab") ? location.reload() : setAddress(readAddress()));
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  return project ? <ProjectView key={project} id={project} to={to} /> : <Home />;
}

const day = (time: number) => {
  const date = new Date(time);
  return date.toDateString() === new Date().toDateString() ? "Today" : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

function Home() {
  const [projects, setProjects] = useState<ProjectListItem[]>();
  const [path, setPath] = useState("");
  const [about, setAbout] = useState("");
  const [starting, setStarting] = useState(false);
  const [choice, setChoice] = useState<Choice & { place: Place }>();
  const [canvases, setCanvases] = useState<string>();
  /** The place for new canvases, while it is being changed. */
  const [moving, setMoving] = useState<string>();
  const [error, setError] = useState<string>();
  const [gone, setGone] = useState(false);
  /** The folder that was clicked, until its canvas is there. */
  const [opening, setOpening] = useState<string>();
  const fail = useCallback((error: unknown) => (error instanceof SignedOut ? setGone(true) : setError(messageOf(error))), []);
  const [settings, setSettings] = useState(false);
  const openSettings = useCallback(() => setSettings(true), []);
  useSettingsShortcut(openSettings);
  const preferences = useSettings(fail, settings);
  useEffect(() => {
    document.title = "Wanderful";
    let asking = false;
    const load = async () => {
      if (asking) return;
      asking = true;
      await get<ProjectListItem[]>("projects").then(setProjects, fail);
      asking = false;
    };
    void load();
    get<{ canvases: string }>("settings").then(({ canvases }) => setCanvases(canvases), fail);
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, []);
  const go = ({ id }: ProjectInfo) => void (location.hash = `project=${id}`);
  const open = async (folder: string, place?: Place) => {
    setError(undefined);
    setOpening(folder);
    try {
      const found = await postAgain<ProjectInfo | Choice>("projects", { path: folder, place });
      if ("choose" in found) setChoice({ ...found, place: found.suggested });
      else go(found);
    } catch (error) {
      fail(error);
    } finally {
      setOpening(undefined);
    }
  };
  const start = async (about: string) => {
    if (starting) return;
    setStarting(true);
    setError(undefined);
    try {
      const made = await post<ProjectInfo>("canvas", { about });
      if (about.trim()) sessionStorage.setItem(`first:${made.id}`, about.trim());
      go(made);
    } catch (error) {
      setStarting(false);
      fail(error);
    }
  };
  const pick = (then: (path: string) => unknown) => post<{ path?: string }>("pick-folder").then(({ path }) => (path ? then(path) : undefined), fail);
  const keepIn = (canvases: string) => post<{ canvases: string }>("settings", { canvases }).then(({ canvases }) => { setCanvases(canvases); setMoving(undefined); }, fail);
  if (gone) return <Gone />;
  return (
    <main className="hin">
      <header className="home-title">
        <h1>What do you want to look into?</h1>
        <button className="ib" aria-haspopup="dialog" aria-keyshortcuts="Meta+, Control+," aria-label="Settings" title="Settings" onClick={(event) => { event.currentTarget.focus(); openSettings(); }}><Icon name="cog" /></button>
      </header>
      {settings && <Settings preferences={preferences} close={() => setSettings(false)} />}
      <form className="hs" onSubmit={(event) => { event.preventDefault(); void start(about); }}>
        <input name="about" value={about} onChange={(event) => setAbout(event.target.value)} placeholder="Ask something, and it becomes a canvas" aria-label="First question" autoFocus={HERE} />
        <button className="chip pri" disabled={starting}>{about.trim() ? "Ask" : "Empty canvas"}</button>
      </form>
      <h2>Projects</h2>
      {choice ? (
        <form className="choice" onSubmit={(event) => { event.preventDefault(); void open(choice.path, choice.place); }}>
          <b>{choice.path}</b>
          <PlaceChoice place={choice.place} git={choice.git} pick={(place) => setChoice({ ...choice, place })} />
          <div className="acts"><button className="chip pri" autoFocus>Open</button><button type="button" className="chip" onClick={() => setChoice(undefined)}>Cancel</button></div>
        </form>
      ) : (
        <form className="hs" onSubmit={(event) => { event.preventDefault(); void open(path); }}>
          <input name="path" value={path} onChange={(event) => setPath(event.target.value)} placeholder="~/Projects/garden" aria-label="Folder path" />
          {path || !HERE ? <button className="chip" disabled={!path}>Open</button> : <button type="button" className="chip" onClick={() => pick(open)}><Icon name="folder" />Open folder</button>}
        </form>
      )}
      {error && <p className="err" role="alert">{error}</p>}
      <ul className="list">
        {projects?.map((item) => (
          <li key={item.id}>
            <button className="pj" disabled={item.missing} onClick={() => open(item.path)}>
              <Icon name="folder" />
              <span className="pn"><b>{item.name}</b><small>{item.path}</small></span>
              <span className="ps">{opening === item.path ? <><i className="spin" />Opening</> : item.missing ? "Folder not found" : item.status === "asking" ? "Needs your answer" : item.status === "working" ? <><i className="spin" />Working</> : ""}</span>
              <span className="pw">{day(item.openedAt)}</span>
            </button>
          </li>
        ))}
        {projects?.length === 0 && <li className="none">Nothing here yet. Ask something, or open a folder.</li>}
      </ul>
      {canvases && (moving === undefined
        ? <p className="keep">New canvases go in <code>{canvases}</code> <button className="lk" onClick={() => setMoving(canvases)}>Change</button></p>
        : <form className="hs" onSubmit={(event) => { event.preventDefault(); void keepIn(moving); }}>
            <input name="canvases" value={moving} autoFocus aria-label="Folder for new canvases" onChange={(event) => setMoving(event.target.value)} />
            {HERE && <button type="button" className="chip" onClick={() => pick(setMoving)}><Icon name="folder" />Pick</button>}
            <button className="chip pri">Save</button><button type="button" className="chip" onClick={() => setMoving(undefined)}>Cancel</button>
          </form>)}
    </main>
  );
}

showLook(readLook());
followKeyboard();
createRoot(document.getElementById("app")!).render(<App />);
