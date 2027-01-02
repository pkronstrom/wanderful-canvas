import { endsIn, type Item, type PluginHelp, type PluginInfo, type PluginWant, siteOf } from "./shared.ts";

/** How a plugin stands, for the page and the server. Switching it on is the user's yes to all that its manifest names, and to nothing else. */

export const hostOf = (address: string | undefined): string | undefined => {
  const plain = address?.replace(/\{\w+\}/g, "x");
  return plain && URL.canParse(plain) ? new URL(plain).host : undefined;
};
/** “a”, “a and b”, “a, b and c”. */
const joined = (all: string[]) => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);
const unique = (all: string[]) => [...new Set(all)];

type Asking = Pick<PluginInfo, "wants" | "types">;
/** Without what only a type of link uses that is off. */
export const usedOf = ({ wants, types }: Asking) => wants.filter(({ name }) => {
  const using = types.filter(({ uses }) => uses.includes(name));
  return !using.length || using.some(({ on }) => on);
});
/** What lets a plugin make previews of any page, when it is on. */
export const previewsBy = (plugin: Asking & Pick<PluginInfo, "enabled">): PluginWant | undefined => (plugin.enabled ? usedOf(plugin).find(({ page }) => page && !page.sites) : undefined);

/** Programs that it needs and that are not on this computer. */
export const missingOf = (plugin: Asking) => unique(usedOf(plugin).flatMap(({ program }) => (program && !program.found ? [program.name] : [])));

/** Programs that can be installed from its page, or were. */
export const programsOf = (plugin: Asking) => [...new Map(usedOf(plugin).flatMap(({ program }) => (program && (program.own !== undefined || (!program.found && program.from)) ? [[program.name, program] as const] : []))).values()];

/** How it stands, in a few words. */
export function stateOf(plugin: Asking & Pick<PluginInfo, "enabled">): string {
  if (!plugin.enabled) return "Off";
  const missing = missingOf(plugin);
  if (missing.length) return `${joined(missing)} ${missing.length > 1 ? "are" : "is"} missing`;
  return usedOf(plugin).some(({ on, needsKey, hasKey }) => on && needsKey && !hasKey) ? "A key is missing" : "On";
}

/** What it reaches, in one line: the sites and the programs. */
export function reachesOf({ wants }: Pick<PluginInfo, "wants">): string | undefined {
  const sites = unique(wants.flatMap(({ address }) => hostOf(address) ?? []));
  const programs = unique(wants.flatMap(({ program }) => program?.name ?? []));
  return [...(sites.length ? [`Connects to ${joined(sites)}.`] : []), ...(programs.length ? [`Runs ${joined(programs)}.`] : [])].join(" ") || undefined;
}

/** All that a yes allows, for where the whole list of it is not shown: also what has no address of its own, such as pages of any site. */
export function allowsOf(plugin: Pick<PluginInfo, "wants">): string {
  const others = unique(plugin.wants.filter(({ address, program }) => !address && !program).map(({ why }) => why));
  return [reachesOf(plugin), others.length && `It may also: ${others.join("; ")}.`].filter(Boolean).join(" ") || "It connects to nothing.";
}

/** A plugin that could do something with a box. `kind`: what the user can say no to for good, such as “.epub” or a site. `reads`: it gives words, which agents need. */
export type Help = { plugin: PluginHelp["offers"][number]; kind: string; reads: boolean };
/** Who could help with a box for which nothing that is on is made. Only for what a plugin names, and never for one that takes any site. */
export function helpFor(item: Pick<Item, "kind" | "title" | "text" | "removed" | "problem">, on: readonly Pick<PluginInfo, "enabled" | "opens" | "reads" | "sites">[], { offers, never }: PluginHelp): Help | undefined {
  if (item.removed || item.problem) return undefined;
  const using = on.filter(({ enabled }) => enabled);
  if (item.kind === "file") {
    if (using.some(({ opens, reads }) => endsIn(opens, item.title) || endsIn(reads, item.title))) return undefined;
    const plugin = offers.find(({ reads }) => endsIn(reads, item.title)) ?? offers.find(({ opens }) => endsIn(opens, item.title));
    const kind = plugin && [...plugin.reads, ...plugin.opens].find((end) => endsIn([end], item.title))!;
    return kind === undefined || never.includes(kind) ? undefined : { plugin: plugin!, kind, reads: endsIn(plugin!.reads, item.title) };
  }
  const host = item.kind === "link" ? URL.parse(item.text)?.hostname : undefined;
  if (!host || using.some(({ sites }) => siteOf(sites, host))) return undefined;
  const plugin = offers.find(({ sites }) => siteOf(sites, host));
  const kind = plugin && siteOf(plugin.sites, host)!;
  return kind === undefined || never.includes(kind) ? undefined : { plugin: plugin!, kind, reads: true };
}

/** Within limits, so that no plugin makes a box that is a line or has no end. */
export const shapeOf = (width: unknown, height: unknown) => (typeof width === "number" && typeof height === "number" && width > 0 && height > 0 && Number.isFinite(width / height) ? Math.round(Math.min(5, Math.max(0.5, width / height)) * 100) / 100 : undefined);
