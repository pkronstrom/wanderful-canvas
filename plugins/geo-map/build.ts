// Makes dist/, which is in git: what is there is what gets installed. `bun test` says when it is older than src/.
import { join } from "node:path";

const here = import.meta.dir;
export async function files(): Promise<Record<string, string>> {
  const built = await Bun.build({ entrypoints: [join(here, "src/main.ts")], target: "browser", format: "iife", minify: true });
  if (!built.success) throw new AggregateError(built.logs);
  const read = await Bun.build({ entrypoints: [join(here, "src/read.ts")], target: "bun", format: "esm" });
  if (!read.success) throw new AggregateError(read.logs);
  // Its pictures are for controls we do not use, and nothing can be loaded here.
  const leaflet = (await Bun.file(join(here, "node_modules/leaflet/dist/leaflet.css")).text()).replace(/url\([^)]*\)/g, "none");
  return { "dist/read.js": await read.outputs[0]!.text(), "dist/view.js": await built.outputs[0]!.text(), "dist/view.css": `${leaflet}\n${await Bun.file(join(here, "src/main.css")).text()}` };
}
if (import.meta.main) for (const [name, text] of Object.entries(await files())) await Bun.write(join(here, name), text);
