/** The id of a YouTube video, and where in it to start. */
export function videoOf(address: string): { id: string; start: number } | undefined {
  const url = URL.parse(address);
  const host = url?.hostname.replace(/^(www|m|music)\./, "");
  const id = host === "youtu.be" ? url!.pathname.slice(1) : host === "youtube.com" ? (url!.searchParams.get("v") ?? url!.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1]) : undefined;
  if (!id || !/^[\w-]{11}$/.test(id)) return undefined;
  const [, h = 0, m = 0, s = 0] = (url!.searchParams.get("t") ?? url!.searchParams.get("start") ?? "").match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/) ?? [];
  return { id, start: Number(h) * 3600 + Number(m) * 60 + Number(s) };
}
/** Only its name can be read without one. */
export const NO_VIDEO = "What is said in a video needs a plugin that is on and allowed. See Settings, Plugins.";
