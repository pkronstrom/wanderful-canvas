import { useEffect, useState } from "react";
import type { AllowedCommands, AlwaysOffer, ProjectListItem } from "../shared.ts";
import { get, messageOf, post } from "./api.ts";
import { Always, Icon } from "./parts.tsx";

/** Every command that the user always allows, by project, each with a button to take it back. */
export function AllowedList() {
  const [known, setKnown] = useState<AllowedCommands>();
  const [error, setError] = useState<string>();
  const show = (list: Promise<AllowedCommands>) => {
    setError(undefined);
    list.then(setKnown, (error) => setError(messageOf(error)));
  };
  useEffect(() => show(get("allowed")), []);
  const projects = [...new Set(known?.rules.map((rule) => rule.project))];
  return (
    <>
      <h2>Allowed commands</h2>
      <p>These run without a question, in their own project only. They can change files only in its folder, among temporary files and in the caches of build tools. “…” stands for more after it, such as names of files. Options that are not known to be harmless still ask. A name with “:” after it is a server under Connections, with the tool that you allowed.</p>
      {(error ?? known?.trouble) && <p className="err" role="alert">{error ?? known?.trouble}</p>}
      <div className="binned">
        {projects.map((project) => (
          <section key={project}><b>{project}</b>
            {known!.rules.filter((rule) => rule.project === project).map((rule) => (
              <div key={rule.id}><span title={`${rule.says}${rule.added && `\nSince ${rule.added}`}`}><code>{rule.says}</code>{rule.idle && <small> Does not count: this can only be allowed exactly</small>}</span>
                <button className="ib" onClick={() => show(post("allowed/remove", { id: rule.id }))} aria-label={`Do not allow ${rule.says} any more`} title="Ask again from now on"><Icon name="trash" /></button></div>
            ))}
          </section>
        ))}
        {known && !known.trouble && !projects.length && <p>There are none yet. “Always allow” in a question adds one too.</p>}
      </div>
      {known && !known.trouble && <AddCommand added={(list) => { setError(undefined); setKnown(list); }} />}
      {known && <small>The list is in {known.file}</small>}
    </>
  );
}

/** One that the user writes. What it can cover is worked out by the server, as when an agent asks. */
function AddCommand({ added }: { added(list: AllowedCommands): void }) {
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [project, setProject] = useState(() => new URLSearchParams(location.hash.slice(1)).get("project") ?? "");
  const [command, setCommand] = useState("");
  const [offers, setOffers] = useState<AlwaysOffer[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => void get<ProjectListItem[]>("projects").then((all) => {
    const there = all.filter((one) => !one.missing);
    setProjects(there);
    setProject((old) => (there.some((one) => one.id === old) ? old : (there[0]?.id ?? "")));
  }, (error) => setError(messageOf(error))), []);
  const send = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    await work().catch((error) => { setOffers(undefined); setError(messageOf(error)); });
    setBusy(false);
  };
  const fresh = () => { setOffers(undefined); setError(undefined); };
  const pick = (choice: AlwaysOffer["id"]) => void send(async () => {
    added(await post<AllowedCommands>("allowed/add", { project, command, choice }));
    setCommand("");
    setOffers(undefined);
  });
  return (
    <form className="addcmd" onSubmit={(event) => { event.preventDefault(); if (command.trim()) void send(async () => setOffers(await post<AlwaysOffer[]>("allowed/offers", { project, command }))); }}>
      <h3>Allow a command</h3>
      <div className="acts">
        <input name="command" value={command} disabled={busy} onChange={(event) => { setCommand(event.target.value); fresh(); }} placeholder="bun test" aria-label="Command" autoComplete="off" autoCapitalize="off" spellCheck={false} />
        <select value={project} disabled={busy} onChange={(event) => { setProject(event.target.value); fresh(); }} aria-label="In the project">{projects.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select>
        <button className="chip" disabled={busy || !command.trim() || !project}>Continue</button>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {offers && <Always offers={offers} busy={busy} pick={pick} />}
    </form>
  );
}
