import type { PluginInfo, PluginWant } from "./shared.ts";

/**
 * What the user is asked before a plugin gets anything, in few lines. Used by the page, which shows them, and by the server, which
 * allows nothing else. What Wanderful says and what the plugin says are kept apart, so neither can pass for the other.
 */

/** What a plugin wrote, between “ and ”. It cannot end them, and leaves no gaps or towers of signs that would push other lines away. */
export const quoted = (text: string) => `“${text.replace(/[\p{Pi}\p{Pf}"„‚❝❞〝〞＂]/gu, "'").replace(/[\p{Z}\p{Default_Ignorable_Code_Point}\u2800]+/gu, " ").replace(/(\p{M}{2})\p{M}+/gu, "$1").trim()}”`;

export const hostOf = (address: string | undefined): string | undefined => {
  const plain = address?.replace(/\{\w+\}/g, "x");
  return plain && URL.canParse(plain) ? new URL(plain).host : undefined;
};
/** “a”, “a and b”, “a, b and c”. */
const joined = (all: string[]) => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);
const ONLY_SOUND = "only when you press Transcribe or say yes to an agent";

const ANY_LINK = "Any site that a link leads to";

type Asking = Pick<PluginInfo, "wants" | "types" | "agents">;
/** Without what only a type of link uses that is off: it would be refused anyway, so there is nothing to ask yet. */
export const usedOf = ({ wants, types }: Asking) => wants.filter(({ name }) => {
  const using = types.filter(({ uses }) => uses.includes(name));
  return !using.length || using.some(({ on }) => on);
});
/** Whether it could work: the program is there, or the address is known. */
export const canWork = ({ program, sound, page, address }: PluginWant) => (program ? !!program.found : !!sound || !!page || !!address);
/** What lets a plugin make previews of any page, when it is on and allowed. */
export const previewsBy = (plugin: Asking & Pick<PluginInfo, "enabled">): PluginWant | undefined => (plugin.enabled ? usedOf(plugin).find(({ on, page }) => on && page && !page.sites) : undefined);
/** What the user has not decided yet. What they said no to is not asked again: it waits in the list of single choices. */
const openOf = (plugin: Asking) => usedOf(plugin).filter(({ on, refused }) => !on && !refused);
/** What one yes would allow. Nothing else may be allowed by it. */
export const asksOf = (plugin: Asking): { wants: PluginWant[]; agents: boolean } => ({
  wants: openOf(plugin).filter(canWork), agents: !!plugin.agents && !plugin.agents.on && !plugin.agents.refused,
});
export const asksAny = (plugin: Asking) => { const { wants, agents } = asksOf(plugin); return agents || wants.length > 0; };

/** One line of the question. `who` and `does` are our words, `learns` those of the plugin. `runs`: whole commands. */
export type Line = { who: string; does: string; learns: string[]; runs: string[] };
const unique = (all: string[]) => [...new Set(all)];
const command = ({ program }: PluginWant) => `${program!.found ?? program!.name} ${program!.line}`;

/**
 * Many wishes for the same program or the same site become one line. Sites that learn the same share one, and each is named. Programs
 * come first and then what reaches any address, because these can do the most.
 */
export function linesOf(wants: PluginWant[]): Line[] {
  const learnsOf = (some: PluginWant[]) => unique(some.map(({ learns }) => learns));
  const programs = wants.filter(({ program }) => program);
  const any = wants.filter(({ program, sound }) => !program && sound);
  const pages = wants.filter(({ page }) => page);
  const sites = wants.filter(({ program, sound, page }) => !program && !sound && !page);
  const shared = Map.groupBy(unique(sites.map(({ address }) => hostOf(address) ?? "")), (host) => JSON.stringify(learnsOf(sites.filter(({ address }) => hostOf(address) === host)).sort()));
  return [
    ...[...Map.groupBy(programs, ({ program }) => program!.name)].map(([who, mine]): Line => ({
      who, does: `runs on this computer, with your own rights${mine.every(({ sound }) => sound) ? `, ${ONLY_SOUND}` : ""}. The web learns`, learns: learnsOf(mine), runs: mine.map(command),
    })),
    ...(any.length ? [{ who: "Any public web address", does: `is asked for sound, ${ONLY_SOUND}. It learns`, learns: learnsOf(any), runs: [] }] : []),
    ...[...Map.groupBy(pages, ({ page }) => (page!.sites ? joined(page!.sites) : ANY_LINK))].map(([who, mine]): Line => ({ who, does: `${mine[0]!.page!.sites?.length === 1 || who === ANY_LINK ? "is" : "are"} visited, and so is the place of the picture. They learn`, learns: learnsOf(mine), runs: [] })),
    ...[...shared].map(([, hosts]): Line => ({ who: joined(hosts), does: hosts.length > 1 ? "learn" : "learns", learns: learnsOf(sites.filter(({ address }) => hosts.includes(hostOf(address) ?? ""))), runs: [] })),
  ];
}

const missingOf = (plugin: Asking) => unique(openOf(plugin).flatMap(({ program }) => (program && !program.found ? [program.name] : [])));
/** What cannot be allowed yet, and why. It stops nothing else. */
export function waitingFor(plugin: Asking): string[] {
  const missing = missingOf(plugin);
  return [
    ...(missing.length ? [`${joined(missing)} ${missing.length > 1 ? "are" : "is"} not installed on this computer. All else works without ${missing.length > 1 ? "them" : "it"}.`] : []),
    ...openOf(plugin).filter((want) => !want.program && !canWork(want)).map(({ why }) => `${quoted(why)} needs the address of a service. You can give one later, on the page of the plugin.`),
  ];
}

/** How it stands, in a few words. `asks`: they lead to the question. */
export function stateOf(plugin: Asking & Pick<PluginInfo, "enabled">): { says: string; asks?: true } {
  if (!plugin.enabled) return { says: "Off" };
  if (asksAny(plugin)) return { says: "Needs your OK", asks: true };
  const missing = missingOf(plugin);
  if (missing.length) return { says: `${joined(missing)} ${missing.length > 1 ? "are" : "is"} missing` };
  const used = usedOf(plugin);
  if (used.some(({ on, needsKey, hasKey }) => on && needsKey && !hasKey)) return { says: "A key is missing" };
  return { says: used.length && !used.some(({ on }) => on) ? "On, with nothing allowed" : "On" };
}

/** What a single thing means, below its reason. */
export function saysOf({ learns, address, program, sound, page }: PluginWant): string {
  const only = sound ? `${ONLY_SOUND[0]!.toUpperCase()}${ONLY_SOUND.slice(1)}. ` : "";
  if (program) return program.found ? `${only}Runs ${program.name} on this computer, with your own rights. The web learns ${quoted(learns)}` : `${program.name} is not installed on this computer`;
  if (sound) return `${only}The place where the sound is learns ${quoted(learns)}`;
  if (page) return `The site of the link and the place of the picture learn ${quoted(learns)}`;
  return address ? `${hostOf(address)} learns ${quoted(learns)}` : `Needs the address of a service. It learns ${quoted(learns)}`;
}
