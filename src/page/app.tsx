import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ProjectInfo, ProjectListItem } from "../shared.ts";
import { get, messageOf, post, SignedOut } from "./api.ts";
import { followKeyboard, HERE, readLook, showLook } from "./look.ts";
import { Icon } from "./parts.tsx";
import { ProjectView } from "./project.tsx";
import { Gone } from "./sign-ins.tsx";

const projectInAddress = () => new URLSearchParams(location.hash.slice(1)).get("project");

function App() {
  const [project, setProject] = useState(projectInAddress);
  useEffect(() => {
    const changed = () => setProject(projectInAddress());
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  return project ? <ProjectView key={project} id={project} /> : <Home />;
}

const day = (time: number) => {
  const date = new Date(time);
  return date.toDateString() === new Date().toDateString() ? "Today" : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

function Home() {
  const [projects, setProjects] = useState<ProjectListItem[]>();
  const [path, setPath] = useState("");
  const [error, setError] = useState<string>();
  const [gone, setGone] = useState(false);
  const fail = (error: unknown) => (error instanceof SignedOut ? setGone(true) : setError(messageOf(error)));
  useEffect(() => {
    document.title = "Wanderful";
    const load = () => get<ProjectListItem[]>("projects").then(setProjects, fail);
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, []);
  const open = async (folder: string) => {
    setError(undefined);
    try {
      location.hash = `project=${(await post<ProjectInfo>("projects", { path: folder })).id}`;
    } catch (error) {
      fail(error);
    }
  };
  const pick = () => post<{ path?: string }>("pick-folder").then(({ path }) => (path ? open(path) : undefined), fail);
  if (gone) return <Gone />;
  return (
    <main className="hin">
      <h1>Projects</h1>
      <form className="hs" onSubmit={(event) => { event.preventDefault(); void open(path); }}>
        <input value={path} onChange={(event) => setPath(event.target.value)} placeholder="~/Projects/garden" aria-label="Folder path" autoFocus={HERE} />
        {path || !HERE ? <button className="chip pri" disabled={!path}>Open</button> : <button type="button" className="chip pri" onClick={pick}><Icon name="folder" />Open folder</button>}
      </form>
      {error && <p className="err" role="alert">{error}</p>}
      <ul className="list">
        {projects?.map((item) => (
          <li key={item.id}>
            <button className="pj" disabled={item.missing} onClick={() => open(item.path)}>
              <Icon name="folder" />
              <span className="pn"><b>{item.name}</b><small>{item.path}</small></span>
              <span className="ps">{item.missing ? "Folder not found" : item.status === "asking" ? "Needs your answer" : item.status === "working" ? <><i className="spin" />Working</> : ""}</span>
              <span className="pw">{day(item.openedAt)}</span>
            </button>
          </li>
        ))}
        {projects?.length === 0 && <li className="none">Open a folder to start. It becomes a project.</li>}
      </ul>
    </main>
  );
}

showLook(readLook());
followKeyboard();
createRoot(document.getElementById("app")!).render(<App />);
