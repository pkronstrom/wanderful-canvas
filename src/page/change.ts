import type { Change } from "../shared.ts";

/** Does to the canvas what `one` says. What an agent did is taken back with it, and done again. */
export async function change(one: Change, send: (path: string, body?: unknown) => Promise<unknown>): Promise<void> {
  await Promise.all((one.restore ?? []).map((item) => send(`item/${item}/restore`)));
  if (one.move) await send("move", { ...one.move, frames: [], by: "undo" });
  for (const frame of one.frames ?? []) await send(`frame/${frame.id}`, { ...frame, colour: frame.colour ?? null, boxes: frame.boxes ?? null });
  if (one.layout?.length) await send("layout", { by: "undo", nodes: one.layout });
  if (one.relations?.length) await send("relations", { relations: one.relations });
  await Promise.all((one.colours ?? []).map(([item, colour]) => send(`item/${item}/colour`, { colour })));
  if (one.badges?.length) await send("badges", { badges: one.badges });
  if (one.text) await send(`item/${one.text.id}/text`, { text: one.text.text, stamp: one.text.stamp });
  await Promise.all((one.remove ?? []).map((item) => send(`item/${item}/remove`)));
}
