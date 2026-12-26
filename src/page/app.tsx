import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { targetInHash } from "../ref-link.ts";
import type { Choice, Place, ProjectInfo, ProjectListItem } from "../shared.ts";
import { get, messageOf, post, postAgain, SignedOut } from "./api.ts";
import { Menu, type MenuAt, MoreButton } from "./menu.tsx";
import { followKeyboard, HERE, ON_THIS_MAC, readLook, showLook } from "./look.ts";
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
  /** The folder that is typed, where the computer's own window cannot be used. */
  const [path, setPath] = useState<string>();
  const [starting, setStarting] = useState(false);
  const [choice, setChoice] = useState<Choice & { place: Place }>();
  const [canvases, setCanvases] = useState<string>();
  const [error, setError] = useState<string>();
  const [gone, setGone] = useState(false);
  /** The folder that was clicked, until its canvas is there. */
  const [opening, setOpening] = useState<string>();
  const fail = useCallback((error: unknown) => (error instanceof SignedOut ? setGone(true) : setError(messageOf(error))), []);
  const [settings, setSettings] = useState<"all" | "canvases">();
  const openSettings = useCallback(() => setSettings("all"), []);
  const [menu, setMenu] = useState<MenuAt>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  /** The project that is being renamed, or that is deleted after a yes. */
  const [changing, setChanging] = useState<{ id: string; to: "rename" | "delete"; busy?: boolean }>();
  useSettingsShortcut(openSettings);
  const preferences = useSettings(fail, !!settings);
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
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, []);
  // Also after Settings closes, where it can be changed.
  useEffect(() => { if (!settings) get<{ canvases: string }>("settings").then(({ canvases }) => setCanvases(canvases), fail); }, [settings, fail]);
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
  const start = async () => {
    if (starting) return;
    setStarting(true);
    setError(undefined);
    try {
      const made = await post<ProjectInfo>("canvas");
      go(made);
    } catch (error) {
      setStarting(false);
      fail(error);
    }
  };
  const pick = () => post<{ path?: string }>("pick-folder").then(({ path }) => (path ? open(path) : undefined), fail);
  const rename = (item: ProjectListItem, wanted: string) => {
    setChanging(undefined);
    const name = wanted.trim();
    if (!name || name === item.name) return;
    setError(undefined);
    post(`projects/${item.id}/name`, { name }).then(() => setProjects((all) => all?.map((one) => (one.id === item.id ? { ...one, name } : one))), fail);
  };
  const remove = (item: ProjectListItem) => {
    setChanging({ id: item.id, to: "delete", busy: true });
    setError(undefined);
    post(`projects/${item.id}/remove`).then(() => setProjects((all) => all?.filter((one) => one.id !== item.id)), fail).finally(() => setChanging(undefined));
  };
  const menuOf = (item: ProjectListItem, x: number, y: number): MenuAt => ({ x, y, title: item.name, groups: [
    ...(item.missing ? [] : [[
      { label: "Open", icon: "folder" as const, run: () => void open(item.path) },
      { label: "Rename", icon: "edit" as const, run: () => setChanging({ id: item.id, to: "rename" }) },
      ...(ON_THIS_MAC ? [{ label: "Open in Finder", icon: "ref" as const, run: () => void post(`projects/${item.id}/show-folder`).catch(fail) }] : []),
    ]]),
    [{ label: "Delete…", icon: "trash", run: () => setChanging({ id: item.id, to: "delete" }) }],
  ] });
  if (gone) return <Gone />;
  return (
    <main className="hin">
      <header className="home-title">
        <h1>What do you want to look into?</h1>
        <button className="ib" aria-haspopup="dialog" aria-keyshortcuts="Meta+, Control+," aria-label="Settings" title="Settings" onClick={(event) => { event.currentTarget.focus(); openSettings(); }}><Icon name="cog" /></button>
      </header>
      {settings && <Settings preferences={preferences} section={settings === "canvases" ? "New canvases" : undefined} close={() => setSettings(undefined)} />}
      <div className="hs">
        <button className="chip pri" disabled={starting} onClick={() => void start()}><Icon name="plus" />New canvas</button>
        <button className="chip" aria-expanded={HERE ? undefined : path !== undefined} onClick={() => (HERE ? void pick() : setPath(path === undefined ? "" : undefined))}><Icon name="folder" />Open folder</button>
      </div>
      {choice ? (
        <form className="choice" onSubmit={(event) => { event.preventDefault(); void open(choice.path, choice.place); }}>
          <b>{choice.path}</b>
          <PlaceChoice place={choice.place} git={choice.git} pick={(place) => setChoice({ ...choice, place })} />
          <div className="acts"><button className="chip pri" autoFocus>Open</button><button type="button" className="chip" onClick={() => setChoice(undefined)}>Cancel</button></div>
        </form>
      ) : path !== undefined && (
        <form className="hs" onSubmit={(event) => { event.preventDefault(); void open(path); }}>
          <input name="path" value={path} autoFocus onChange={(event) => setPath(event.target.value)} placeholder="~/Projects/garden" aria-label="Folder path" />
          <button className="chip" disabled={!path}>Open</button>
        </form>
      )}
      {error && <p className="err" role="alert">{error}</p>}
      <h2>Projects</h2>
      <ul className="list">
        {projects?.map((item) => changing?.id === item.id ? (
          <li key={item.id}>
            {changing.to === "rename"
              ? <div className="pj"><Icon name="folder" /><input name="project" autoFocus defaultValue={item.name} maxLength={120} aria-label="Name of this project" onFocus={(event) => event.target.select()}
                  onBlur={(event) => rename(item, event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { event.currentTarget.value = item.name; event.currentTarget.blur(); } }} /></div>
              : <div className="sure-of" role="alertdialog" aria-label={`Delete ${item.name}`} onKeyDown={(event) => { if (event.key === "Escape" && !changing.busy) setChanging(undefined); }}>
                  <b>Delete {item.name}?</b>
                  <p>Its {item.canvases === 1 ? "canvas" : "canvases"} and chats are taken out of Wanderful, and cannot be restored here. {!item.missing && <>The folder <code>{item.path}</code> stays, with all files in it.</>}</p>
                  <div className="acts"><button className="chip pri" disabled={changing.busy} onClick={() => remove(item)}>{changing.busy ? "Deleting…" : "Delete"}</button><button className="chip" autoFocus disabled={changing.busy} onClick={() => setChanging(undefined)}>Cancel</button></div>
                </div>}
          </li>
        ) : (
          <li key={item.id} onContextMenu={(event) => { event.preventDefault(); setMenu(menuOf(item, event.clientX, event.clientY)); }}>
            <button className="pj" aria-disabled={item.missing || undefined} onClick={() => { if (!item.missing) void open(item.path); }}>
              <Icon name="folder" />
              <span className="pn"><b>{item.name}</b><small>{item.path}</small></span>
              <span className="ps">{opening === item.path ? <><i className="spin" />Opening</> : item.missing ? "Folder not found" : item.status === "asking" ? "Needs your answer" : item.status === "working" ? <><i className="spin" />Working</> : ""}</span>
              {!item.missing && !!item.canvases && <span className="pc">{item.canvases} {item.canvases === 1 ? "canvas" : "canvases"}</span>}
              <span className="pw">{day(item.openedAt)}</span>
            </button>
            <MoreButton title={item.name} />
          </li>
        ))}
        {projects?.length === 0 && <li className="none">Nothing here yet. Start a canvas, or open a folder.</li>}
      </ul>
      {canvases && <p className="keep">New canvases go in <code>{canvases}</code> <button className="lk" onClick={() => setSettings("canvases")}>Change</button></p>}
      {menu && <Menu menu={menu} close={closeMenu} />}
    </main>
  );
}

showLook(readLook());
followKeyboard();
createRoot(document.getElementById("app")!).render(<App />);
