import { useContext, useEffect, useState } from "react";
import { folderIn, inTheOpen, type Place, placeIn, USUAL_FOLDER } from "../shared.ts";
import { get, messageOf, post } from "./api.ts";
import { HERE } from "./look.ts";
import { Icon } from "./parts.tsx";
import { PluginsContext } from "./plugin.tsx";

/** Whether a canvas's files are right in the folder or kept apart in it. */
export const PlaceChoice = ({ place, git, pick }: { place: Place; git: boolean; pick: (place: Place) => void }) => (
  <fieldset className="where">
    <legend>Notes and files of the canvas</legend>
    <label><input type="radio" name="place" checked={place === "expanded"} onChange={() => pick("expanded")} /><span>Tidy in this folder<small>{git ? "This is a git repository, so notes and dropped files can end up in git." : "For research and notes. You see everything when you open the folder."}</small></span></label>
    <label><input type="radio" name="place" checked={place !== "expanded"} onChange={() => pick("contained")} /><span>In one folder inside it<small>For code and folders with other things in them.</small></span></label>
    {place !== "expanded" && <label className="in"><span>Name</span><input name="folder" value={folderIn(place)} placeholder={USUAL_FOLDER} required spellCheck={false} autoCapitalize="off" maxLength={80} onChange={(event) => pick(placeIn(event.target.value))} />
      <small>{!inTheOpen(place) ? "Hidden, because it begins with a dot. Git leaves it out, and many programs that sync files do too." : git ? "You see it like any other folder. This is a git repository, so what is in it can end up in git." : "You see it like any other folder, and it syncs like one."}</small></label>}
  </fieldset>
);

/** Files that are in the project but not on the canvas, to tick. */
export function FromFolder({ project, add, close }: { project: string; add: (paths: string[]) => void; close: () => void }) {
  const [files, setFiles] = useState<string[]>();
  const [error, setError] = useState<string>();
  const [words, setWords] = useState("");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => void get<string[]>(`projects/${project}/others`).then(setFiles, (error) => setError(messageOf(error))), [project]);
  const shown = files?.filter((file) => file.toLowerCase().includes(words.trim().toLowerCase())) ?? [];
  const tick = (file: string) => {
    const next = new Set(ticked);
    if (!next.delete(file)) next.add(file);
    setTicked(next);
  };
  return (
    <form className="sheet" role="dialog" aria-label="Add from the folder" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onSubmit={(event) => { event.preventDefault(); add([...ticked]); close(); }} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
      <h2>Add from the folder</h2>
      <p className="empty">The files stay where they are, and the boxes follow them.</p>
      <input name="find" value={words} autoFocus placeholder="Find a file" aria-label="Find a file" onChange={(event) => setWords(event.target.value)} />
      <div className="pick">
        {error ? <p className="err" role="alert">{error}</p> : !files ? <p>Looking…</p> : shown.length === 0 && <p>{files.length ? "No file by that name." : "Everything in the folder is on the canvas."}</p>}
        {shown.map((file) => <label key={file}><input type="checkbox" checked={ticked.has(file)} onChange={() => tick(file)} /><span>{file}</span></label>)}
      </div>
      <div className="acts"><button className="chip pri" disabled={!ticked.size}>{ticked.size > 1 ? `Add ${ticked.size} files` : "Add"}</button><button type="button" className="chip" onClick={close}>Cancel</button></div>
    </form>
  );
}

/** The part of Settings about where new canvases go. */
export function NewCanvases() {
  const [saved, setSaved] = useState<string>();
  const [wanted, setWanted] = useState("");
  const [error, setError] = useState<string>();
  const show = ({ canvases }: { canvases: string }) => { setSaved(canvases); setWanted(canvases); setError(undefined); };
  const fail = (error: unknown) => setError(messageOf(error));
  useEffect(() => void get<{ canvases: string }>("settings").then(show, fail), []);
  return (
    <>
      <h2>New canvases</h2>
      <p>Each new canvas gets a folder of its own in here. Those you already have stay where they are.</p>
      <form className="hs" onSubmit={(event) => { event.preventDefault(); post<{ canvases: string }>("settings", { canvases: wanted }).then(show, fail); }}>
        <input name="canvases" value={wanted} disabled={saved === undefined} aria-label="Folder for new canvases" onChange={(event) => setWanted(event.target.value)} />
        {HERE && <button type="button" className="chip" onClick={() => post<{ path?: string }>("pick-folder").then(({ path }) => { if (path) setWanted(path); }, fail)}><Icon name="folder" />Pick</button>}
        <button className="chip pri" disabled={!wanted.trim() || wanted === saved}>Save</button>
      </form>
      {error && <p className="err" role="alert">{error}</p>}
    </>
  );
}

/** The part of Settings that is only about the open project. */
export function ProjectSettings({ id, place, folder }: { id: string; place: Place; folder: { path: string; git: boolean; conversations: boolean; exports: { on: boolean; problem?: string }; arrivals?: { on: boolean } } }) {
  const kept = useContext(PluginsContext).filter((one) => one.enabled).flatMap((one) => one.exports.filter(({ kept }) => kept).map(({ name }) => name));
  const [error, setError] = useState<string>();
  const [wanted, setWanted] = useState(place);
  const [moving, setMoving] = useState(false);
  // It changed, here or on another page.
  useEffect(() => setWanted(place), [place]);
  const move = () => {
    setError(undefined);
    setMoving(true);
    post(`projects/${id}/place`, { place: wanted }).catch((error) => setError(messageOf(error))).finally(() => setMoving(false));
  };
  return (
    <>
      <h2>This project</h2>
      <PlaceChoice place={wanted} git={folder.git} pick={setWanted} />
      <p>They are now in <code>{folder.path}</code></p>
      {wanted !== place && <p>Only what Wanderful made or you dropped here is moved. Your other files stay where they are, and you can switch back.</p>}
      {wanted !== place && <button className="chip pri" disabled={moving || (wanted !== "expanded" && !folderIn(wanted).trim())} onClick={move}>{moving ? "Moving…" : "Move the files"}</button>}
      {folder.arrivals && <fieldset className="where"><legend>New files</legend><label><input type="checkbox" name="arrivals" checked={folder.arrivals.on} onChange={() => { setError(undefined); post(`projects/${id}/arrivals`, { on: !folder.arrivals!.on }).catch((error) => setError(messageOf(error))); }} /><span>Put new files from there on the canvas<small>For files that other programs or a sync add. {place === "expanded" ? "Here that is every new file of the project. " : ""}Files that are there already stay as they are. “Add from the folder…” takes those.</small></span></label></fieldset>}
      <fieldset className="where"><legend>Conversations</legend><label><input type="checkbox" name="conversations" checked={folder.conversations} onChange={() => { setError(undefined); post(`projects/${id}/conversation-files`, { on: !folder.conversations }).catch((error) => setError(messageOf(error))); }} /><span>Keep conversations there as text too<small>One Markdown file for each in <code>conversations</code>, new after every answer. For reading in other programs: changes made there do not come back. Hidden ones are left out, and switching this off takes the files away.{folder.git && " This is a git repository, so they can end up in git."}</small></span></label></fieldset>
      {kept.length > 0 && <fieldset className="where"><legend>Automatic export</legend><label><input type="checkbox" name="exports" checked={folder.exports.on} onChange={() => { setError(undefined); post(`projects/${id}/kept-exports`, { on: !folder.exports.on }).catch((error) => setError(messageOf(error))); }} /><span>Export there automatically<small>{kept.join(", ")}: one file for each canvas, written again soon after a change. Changes made there do not come back. Hidden boxes are left out, and switching this off takes the files away.{folder.git && " This is a git repository, so they can end up in git."}</small></span></label>{folder.exports.on && folder.exports.problem && <p className="err">{folder.exports.problem}</p>}</fieldset>}
      {error && <p className="err" role="alert">{error}</p>}
    </>
  );
}
