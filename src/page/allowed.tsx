import { useEffect, useState } from "react";
import type { AllowedCommands } from "../shared.ts";
import { get, messageOf, post } from "./api.ts";
import { Icon } from "./parts.tsx";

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
      <p>These run without a question, in their own project only. They can change files only in its folder, among temporary files and in the caches of build tools. “…” stands for more after it, such as names of files. Options that are not known to be harmless still ask. “Always allow” in a question adds one.</p>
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
        {known && !known.trouble && !projects.length && <p>No command is always allowed.</p>}
      </div>
      {known && <small>The list is in {known.file}</small>}
    </>
  );
}
