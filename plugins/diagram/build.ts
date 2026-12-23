// Makes dist/, which is in git: what is there is what gets installed. `bun test` says when it is older than src/.
import { join } from "node:path";

const here = import.meta.dir;
export async function files(): Promise<Record<string, string>> {
  const built = await Bun.build({ entrypoints: [join(here, "src/main.ts")], target: "browser", format: "iife", minify: true });
  if (!built.success) throw new AggregateError(built.logs);
  // The licences ask that their words go along, and only the script gets installed.
  const words = await Promise.all(["LICENSE", "THIRD_PARTY_NOTICES"].map((name) => Bun.file(join(here, "node_modules/mermaid", name)).text()));
  return { "dist/view.js": `/*!\nMermaid\n\n${words.join("\n").replaceAll("*/", "* /")}*/\n${await built.outputs[0]!.text()}`, "dist/view.css": await Bun.file(join(here, "src/main.css")).text() };
}
if (import.meta.main) for (const [name, text] of Object.entries(await files())) await Bun.write(join(here, name), text);
